import { getCosmoLinks } from "@/lib/server/cosmo-accounts.server";
import { db, type WebTx } from "@/lib/server/db";
import { resolveTargetReports } from "@/lib/server/reports.server";
import { recordStaffAudit } from "@/lib/server/staff-audit.server";
import { publishTradeUpdates } from "@/lib/server/trade-events.server";
import {
  endTrade,
  insertTradeEvent,
  type LockedTrade,
  type LockedUser,
  lockParties,
  lockTrade,
  notifyUsers,
  refuseTrade,
} from "@/lib/server/trades/trade.server";
import { holdsAddress } from "@/lib/universal/cosmo-accounts";
import { hasMailableEmail, isBanActive } from "@apollo/auth/guard";
import { tradeMessages, user } from "@apollo/database/web/schema";
import type { StaffAuditDetail, TradeSide } from "@apollo/database/web/types";
import {
  isLiveTrade,
  type TradeEvent,
  type TradeState,
  transition,
} from "@apollo/trades/lifecycle";
import { REMINDER_GAP_HOURS } from "@apollo/trades/timers";
import { and, eq, gt, sql } from "drizzle-orm";

/**
 * The audit action a staff trade action records; `actOnTrade` adds the
 * staff member, the trade and its dispute report.
 */
type StaffTradeAction =
  | { action: "trade:complete" | "trade:cancel" }
  | {
      action: "trade:extend";
      detail: Extract<StaffAuditDetail, { kind: "trade-extend" }>;
    };

/**
 * Refuses a staff member acting on a trade or a rating they're a party to, by
 * user id or by any address they link, which the row keeps after its party
 * unlinks it or deletes their account.
 */
export async function refuseOwnTrade(
  staffId: string,
  parties: {
    fromUserId: string | null;
    toUserId: string | null;
    fromAddress: string;
    toAddress: string | null;
  },
) {
  const links = await getCosmoLinks(db, staffId);
  if (
    parties.fromUserId === staffId ||
    parties.toUserId === staffId ||
    holdsAddress(links, parties.fromAddress) ||
    holdsAddress(links, parties.toAddress ?? undefined)
  ) {
    refuseTrade("trade_own");
  }
}

// the parties of a trade staff are about to act on, refused when the staff member is one of them
async function readStaffTradeParties(staffId: string, tradeId: string) {
  const parties = await db.query.tradeOffers.findFirst({
    where: { id: tradeId, kind: "trade" },
    columns: {
      fromUserId: true,
      toUserId: true,
      fromAddress: true,
      toAddress: true,
    },
  });
  if (!parties) refuseTrade("trade_not_found");
  await refuseOwnTrade(staffId, parties);
  return parties;
}

/**
 * Runs a staff action on a trade, which staff can't take on their own trades,
 * by user id or by any address they link: locks its parties, then the trade,
 * refuses the event when the trade's status no longer allows it, and lets `act`
 * write the state it moves to and name its audit entry. The trade must still be
 * under the dispute report the action was taken from (none for an undisputed
 * trade), or it is refused as changed. Every open or escalated report on the
 * trade is resolved with it, and the trade is published once that commits.
 * Returns the audit action, which says what the action did.
 */
export async function actOnTrade(
  staffId: string,
  { tradeId, reportId }: { tradeId: string; reportId: string | null },
  event: Extract<
    TradeEvent,
    { type: "staff_complete" | "staff_cancel" | "staff_extend" }
  >,
  act: (
    tx: WebTx,
    trade: LockedTrade,
    users: LockedUser[],
    next: TradeState,
  ) => Promise<StaffTradeAction>,
) {
  const parties = await readStaffTradeParties(staffId, tradeId);

  const { action } = await db.transaction(async (tx) => {
    const users = await lockParties(tx, [parties.fromUserId, parties.toUserId]);
    const trade = await lockTrade(tx, tradeId);
    if (trade.disputeReportId !== reportId) {
      refuseTrade("trade_status_changed");
    }
    const result = transition(trade.state, event);
    if (!result.ok) refuseTrade("trade_status_changed");
    const done = await act(tx, trade, users, result.trade);
    await recordStaffAudit(tx, {
      staffId,
      tradeId,
      reportId: trade.disputeReportId,
      ...done,
    });
    await resolveTargetReports(tx, staffId, "trade", tradeId);
    return done;
  });
  await publishTradeUpdates([tradeId]);
  return action;
}

/**
 * Ends a disputed trade as completed by staff: its objekts leave its
 * listing's pool, which may fill it, and both parties are told the dispute
 * was resolved. Items that never arrived keep no transfer; the staff event
 * records how the trade ended.
 */
export async function completeAsStaff(
  tx: WebTx,
  trade: LockedTrade,
  users: LockedUser[],
  next: TradeState,
  note: string | null,
) {
  await endTrade(tx, trade, next, users);
  await insertTradeEvent(tx, trade.id, {
    type: "completed",
    by: "staff",
    note,
  });
  await notifyUsers(tx, users, {
    type: "trade_dispute_resolved",
    offerId: trade.id,
    actorId: null,
    tokenId: null,
  });
}

/**
 * Reminds one party of a live trade that it is waiting on them: a timeline event both parties
 * read, and a `trade_reminder` notification, which send-notification-emails mails whatever the
 * party's email settings.
 * The trade and its dispute stay as they are.
 * It is refused on a staff member's own trade, once the trade has left the report it was taken
 * from, for a party whose account is gone or banned, and for one reminded in the last
 * REMINDER_GAP_HOURS.
 * Returns whether the party has an address the email can go to.
 */
export async function remindTradeParty(
  staffId: string,
  {
    tradeId,
    reportId,
    side,
  }: { tradeId: string; reportId: string | null; side: TradeSide },
) {
  const parties = await readStaffTradeParties(staffId, tradeId);

  const mailable = await db.transaction(async (tx) => {
    const users = await lockParties(tx, [parties.fromUserId, parties.toUserId]);
    const trade = await lockTrade(tx, tradeId);
    if (trade.disputeReportId !== reportId || !isLiveTrade(trade.state)) {
      refuseTrade("trade_status_changed");
    }
    const recipient = users.find(
      (row) => row.id === (side === "from" ? trade.fromUserId : trade.toUserId),
    );
    if (recipient === undefined || isBanActive(recipient)) {
      refuseTrade("trade_reminder_unreachable");
    }

    const recent = await tx.$count(
      tradeMessages,
      and(
        eq(tradeMessages.tradeId, tradeId),
        eq(tradeMessages.kind, "event"),
        sql`${tradeMessages.event}->>'type' = 'party_reminded'`,
        sql`${tradeMessages.event}->>'side' = ${side}`,
        gt(
          tradeMessages.createdAt,
          sql`now() - make_interval(hours => ${REMINDER_GAP_HOURS})`,
        ),
      ),
    );
    if (recent > 0) refuseTrade("trade_reminder_recent");

    await insertTradeEvent(tx, tradeId, { type: "party_reminded", side });
    await notifyUsers(tx, [recipient], {
      type: "trade_reminder",
      offerId: tradeId,
      actorId: null,
      tokenId: null,
    });
    await recordStaffAudit(tx, {
      staffId,
      action: "trade:remind",
      tradeId,
      reportId: trade.disputeReportId,
    });

    const [account] = await tx
      .select({ email: user.email, emailVerified: user.emailVerified })
      .from(user)
      .where(eq(user.id, recipient.id));
    return account !== undefined && hasMailableEmail(account);
  });
  await publishTradeUpdates([tradeId]);
  return { mailable };
}
