import { env } from "@/lib/env/server";
import { db, type WebTx } from "@/lib/server/db";
import { recordStaffAudit } from "@/lib/server/staff-audit.server";
import { closeOpenOffers, offerParty, tradeParty } from "@/lib/server/trades.server";
import { disputeTrade, lockParties, lockTrade } from "@/lib/server/trades/trade.server";
import type { AuthErrorCode } from "@/lib/universal/errors/auth";
import { ExpectedError } from "@/lib/universal/errors/expected";
import type { BanUserInput } from "@/lib/universal/schema/staff-users";
import type { StaffUser } from "@/lib/universal/staff-users";
import type { Role } from "@apollo/auth";
import { userChangeRefusal } from "@apollo/auth/guard";
import type { UserChange, UserChangeRefusal } from "@apollo/auth/guard";
import { tradeOffers, user } from "@apollo/database/web/schema";
import { liveTradeStatuses } from "@apollo/database/web/types";
import { transition } from "@apollo/trades/lifecycle";
import { and, asc, eq, or, type SQL } from "drizzle-orm";

export type NamedUser = {
  name: string;
  username: string | null;
  displayUsername: string | null;
  avatar: string | null;
};

/**
 * The user columns a relational query selects to build a NamedUser.
 */
export const namedUserColumns = {
  name: true,
  username: true,
  displayUsername: true,
  avatar: true,
} satisfies Record<keyof NamedUser, true>;

/**
 * The relational `columns` and `with` that load a StaffUserRow, joining the
 * user's COSMO account.
 */
export const staffUserFields = {
  columns: namedUserColumns,
  with: { cosmoAccount: { columns: { username: true } } },
} as const;

export type StaffUserRow = NamedUser & {
  cosmoAccount: { username: string } | null;
};

/**
 * The account's Apollo username as the user typed it, falling back to the
 * account name for users who never set one. Staff see it where the user's
 * current COSMO account may not be the one a row describes, such as the link
 * history.
 */
export function apolloUsername(user: NamedUser) {
  return user.displayUsername ?? user.username ?? user.name;
}

/**
 * A user as staff surfaces name them; null when the account was deleted.
 */
export function staffUser(user: StaffUserRow): StaffUser;
export function staffUser(user: StaffUserRow | null): StaffUser | null;
export function staffUser(user: StaffUserRow | null): StaffUser | null {
  if (user === null) {
    return null;
  }
  return user.cosmoAccount === null
    ? { kind: "apollo", username: apolloUsername(user), avatar: user.avatar }
    : {
        kind: "cosmo",
        username: user.cosmoAccount.username,
        avatar: user.avatar,
      };
}

/**
 * Staff user rows for a set of user ids; deleted users are missing from the
 * map.
 */
export async function fetchStaffUsers(ids: string[]) {
  const users =
    ids.length === 0
      ? []
      : await db.query.user.findMany({
          where: { id: { in: ids } },
          columns: { id: true, ...staffUserFields.columns },
          with: staffUserFields.with,
        });

  return new Map(users.map((user) => [user.id, user]));
}

const userChangeErrors = {
  "protected-user": "protected_user",
  "self-ban": "self_ban",
  "self-demotion": "self_demotion",
} satisfies Record<UserChangeRefusal, AuthErrorCode>;

/**
 * Refuses a change the caller's role allows but `userChangeRefusal` doesn't,
 * and a missing target, before the admin plugin is called: its own refusals
 * aren't expected errors.
 */
export async function guardUserChange(
  caller: { id: string; role: Role },
  userId: string,
  change: UserChange,
) {
  const target = await db.query.user.findFirst({
    where: { id: userId },
    columns: { id: true, email: true, emailVerified: true },
  });
  if (!target) {
    throw new ExpectedError("user_not_found");
  }

  const refusal = userChangeRefusal({
    caller,
    target,
    change,
    protectedDomains: env.PROTECTED_EMAIL_DOMAINS,
  });
  if (refusal !== null) {
    throw new ExpectedError(userChangeErrors[refusal]);
  }
}

/**
 * Locks a user being banned, in id order with both parties of the pending offers the ban declines,
 * whose proposers hear of it, and of the trades `alsoSwept` matches.
 * Returns those offers and trades, and the locked users.
 */
export async function lockForBan(tx: WebTx, userId: string, alsoSwept?: SQL) {
  const read = () =>
    tx
      .select({
        id: tradeOffers.id,
        status: tradeOffers.status,
        fromUserId: tradeOffers.fromUserId,
        toUserId: tradeOffers.toUserId,
      })
      .from(tradeOffers)
      .where(
        and(
          eq(tradeOffers.kind, "trade"),
          or(alsoSwept, and(eq(tradeOffers.status, "pending"), offerParty(userId, "answerer"))),
        ),
      )
      .orderBy(asc(tradeOffers.id));
  const users = await lockParties(
    tx,
    [userId, ...(await read()).flatMap((trade) => [trade.fromUserId, trade.toUserId])],
    "no key update",
  );
  /**
   * Read again under the user's lock, which an accept or a send that finished while the ban waited
   * took first, and which nothing new can get past until the ban commits.
   * Their other parties are locked after the rest.
   */
  const trades = await read();
  const late = trades
    .flatMap((trade) => [trade.fromUserId, trade.toUserId])
    .filter((id) => id !== null && !users.some((row) => row.id === id));
  if (late.length > 0) {
    users.push(...(await lockParties(tx, late, "no key update")));
  }
  return { users, trades };
}

/**
 * Bans a user and, in the same transaction, puts their accepted trades on
 * hold under a dispute the ban files for each, removes their open listings
 * and closes their pending offers, so a banned user never has a live trade
 * that isn't with staff. The user and every counterparty to tell are locked
 * first, in id order. Refuses with `ban_trade_party` while the acting admin
 * has a live trade with the user. Returns when the ban ends and the ids of the
 * trades it disputed and the offers it ended.
 */
export async function banAndSweep(
  tx: WebTx,
  staffId: string,
  { userId, reason, expiresIn }: BanUserInput,
) {
  const { users, trades } = await lockForBan(
    tx,
    userId,
    and(eq(tradeOffers.status, "accepted"), tradeParty(userId)),
  );

  // a ban would put the admin's own trade on hold under a dispute they filed
  if (
    await tx.query.tradeOffers.findFirst({
      where: {
        kind: "trade",
        status: { in: [...liveTradeStatuses] },
        OR: [
          { fromUserId: userId, toUserId: staffId },
          { fromUserId: staffId, toUserId: userId },
        ],
      },
      columns: { id: true },
    })
  ) {
    throw new ExpectedError("ban_trade_party");
  }

  const banExpires = expiresIn === null ? null : new Date(Date.now() + expiresIn * 1000);
  await tx
    .update(user)
    .set({ banned: true, banReason: reason, banExpires, updatedAt: new Date() })
    .where(eq(user.id, userId));

  const disputedIds: string[] = [];
  for (const { id, status } of trades) {
    if (status !== "accepted") continue;
    const trade = await lockTrade(tx, id);
    if (!transition(trade.state, { type: "dispute", by: "staff" }).ok) {
      continue;
    }

    const reportId = await disputeTrade(
      tx,
      trade,
      users.filter(
        (row) => row.id !== userId && (row.id === trade.fromUserId || row.id === trade.toUserId),
      ),
      {
        by: "staff",
        reporterId: staffId,
        reason: "party_banned",
        note: reason,
      },
    );
    await recordStaffAudit(tx, {
      staffId,
      action: "trade:dispute",
      tradeId: trade.id,
      reportId,
    });
    disputedIds.push(trade.id);
  }

  const endedIds = await closeOpenOffers(tx, userId, { by: "staff", notify: users });
  return { banExpires, changedIds: [...disputedIds, ...endedIds] };
}
