import {
  deletionProofRefusal,
  deletionStep,
  toDeletionCheck,
} from "@/lib/universal/account-deletion";
import type {
  DeleteAccountResult,
  DeletionBlocked,
  DeletionBlocker,
} from "@/lib/universal/account-deletion";
import { ExpectedError } from "@/lib/universal/errors/expected";
import type { DeletionProof } from "@/lib/universal/schema/account";
import { tradingRefusal } from "@apollo/auth/market-ban";
import * as authSchema from "@apollo/database/auth";
import {
  binderEntries,
  binders,
  cosmoAccounts,
  objektListEntries,
  objektLists,
} from "@apollo/database/web/schema";
import { and, asc, eq, gt, inArray, like } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { deleteAvatar } from "./avatar.server";
import { clearBinderPinCache } from "./binders.server";
import {
  clearAddress,
  type CosmoLinkChange,
  recordCosmoLinkChanges,
} from "./cosmo-accounts.server";
import { db, type DbOrTx, type WebTx } from "./db";
import { closeOpenOffers, liveTradesBlocker } from "./trades.server";
import { publishUserEvent } from "./user-events.server";
import { clearVerification } from "./verification-codes.server";

type BlockerCheck = (executor: DbOrTx, userId: string) => Promise<DeletionBlocker | null>;

/**
 * Each check returns a blocker or null, and deletion is refused while any
 * returns one.
 */
const blockerChecks: readonly BlockerCheck[] = [liveTradesBlocker];

/**
 * Whether the user may delete their account right now. The checks run one
 * after another, so they can share the caller's transaction.
 */
export async function canDeleteAccount(executor: DbOrTx, userId: string) {
  const results: (DeletionBlocker | null)[] = [];
  for (const check of blockerChecks) {
    results.push(await check(executor, userId));
  }
  return toDeletionCheck(results);
}

const DELETION_TOKEN_TTL = 24 * 60 * 60 * 1000;

function deletionTokenIdentifier(token: string) {
  return `delete-account-${token}`;
}

/**
 * Store a single-use token that proves the emailed link reached the account's
 * owner, valid for 24 hours. It replaces the user's earlier tokens, so only
 * the newest email's link can delete the account. The user row is locked
 * first, so two requests at once can't both keep their token.
 */
export async function createDeletionToken(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  await db.transaction(async (tx) => {
    const [caller] = await tx
      .select({ id: authSchema.user.id })
      .from(authSchema.user)
      .where(eq(authSchema.user.id, userId))
      .for("update");
    if (!caller) {
      throw new ExpectedError("not_signed_in");
    }

    await tx
      .delete(authSchema.verification)
      .where(
        and(
          like(authSchema.verification.identifier, deletionTokenIdentifier("%")),
          eq(authSchema.verification.value, userId),
        ),
      );
    await tx.insert(authSchema.verification).values({
      id: crypto.randomUUID(),
      identifier: deletionTokenIdentifier(token),
      value: userId,
      expiresAt: new Date(now.getTime() + DELETION_TOKEN_TTL),
      createdAt: now,
      updatedAt: now,
    });
  });
  return token;
}

type DeletionOutcome =
  | DeletionBlocked
  | {
      status: "deleted";
      links: { address: string; username: string }[];
      avatar: string | null;
    };

/**
 * Delete the account once the proof checks out. The user row is locked first,
 * so a ban, a blocker or a new email can't appear between the checks and the
 * delete, and a blocked deletion leaves the token for a later attempt.
 * A user banned from the app or the market can't delete their account, since deleting unlinks their
 * COSMO account, which they could link to a fresh one and trade again.
 */
export async function deleteAccount(
  { userId, sessionCreatedAt }: { userId: string; sessionCreatedAt: Date },
  proof: DeletionProof,
): Promise<DeleteAccountResult> {
  const result = await db.transaction(async (tx): Promise<DeletionOutcome> => {
    const [caller] = await tx
      .select({
        email: authSchema.user.email,
        banned: authSchema.user.banned,
        banExpires: authSchema.user.banExpires,
        marketBannedAt: authSchema.user.marketBannedAt,
        marketBanExpires: authSchema.user.marketBanExpires,
        avatar: authSchema.user.avatar,
      })
      .from(authSchema.user)
      .where(eq(authSchema.user.id, userId))
      .for("update");
    if (!caller) {
      throw new ExpectedError("not_signed_in");
    }
    if (tradingRefusal(caller) !== null) {
      throw new ExpectedError("account_deletion_banned");
    }

    const check = await canDeleteAccount(tx, userId);
    if (check.status === "blocked") {
      return check;
    }

    const refusal = deletionProofRefusal(
      proof,
      deletionStep(caller.email, sessionCreatedAt, new Date()),
    );
    if (refusal) {
      throw new ExpectedError(refusal);
    }
    if (proof.kind === "email") {
      // expires_at holds UTC without a zone, as drizzle writes a Date, so compare with a Date rather than now()
      const [consumed] = await tx
        .delete(authSchema.verification)
        .where(
          and(
            eq(authSchema.verification.identifier, deletionTokenIdentifier(proof.token)),
            eq(authSchema.verification.value, userId),
            gt(authSchema.verification.expiresAt, new Date()),
          ),
        )
        .returning({ id: authSchema.verification.id });
      if (!consumed) {
        throw new ExpectedError("account_deletion_link_invalid");
      }
    }

    return {
      status: "deleted",
      links: await purgeAccount(tx, userId),
      avatar: caller.avatar,
    };
  });

  if (result.status === "blocked") {
    return result;
  }

  for (const link of result.links) {
    await clearBinderPinCache(link);
  }
  await clearVerification(userId);
  if (result.avatar !== null) {
    await deleteAvatar(result.avatar);
  }
  /**
   * The user row's foreign key deletes the sessions without Better Auth's
   * hooks, so the disconnect is published here.
   */
  await publishUserEvent({ type: "disconnect", userId });
  return { status: "deleted" };
}

/**
 * Unlink every COSMO account the user holds, recording each in the link
 * history, delete what the user row's foreign keys don't reach, close their
 * open listings and pending offers, then delete the row and let them cascade
 * to sessions, credentials, API keys, lists, binders and the notifications
 * they received or caused. Reports they filed keep a null reporter, past
 * trades keep a null party, and the audit tables keep their id. Returns the
 * COSMO links the user had, whose pin caches the caller clears after commit.
 */
async function purgeAccount(tx: WebTx, userId: string) {
  // a multi-row update locks in scan order, so the links are locked in id order first
  await tx
    .select({ id: cosmoAccounts.id })
    .from(cosmoAccounts)
    .where(eq(cosmoAccounts.userId, userId))
    .orderBy(asc(cosmoAccounts.id))
    .for("update");
  const unlinked = await tx
    .update(cosmoAccounts)
    .set({ userId: null, isPrimary: false })
    .where(eq(cosmoAccounts.userId, userId))
    .returning({
      id: cosmoAccounts.id,
      address: cosmoAccounts.address,
      username: cosmoAccounts.username,
    });

  const [first, ...rest] = unlinked.map((link): CosmoLinkChange => ({
    cosmoAccountId: link.id,
    userId,
    event: "unlinked",
    reason: "account-deleted",
  }));
  if (first !== undefined) {
    await recordCosmoLinkChanges(tx, [first, ...rest]);
  }
  /**
   * The user's list and binder entries would go with the user row, but are
   * deleted here in the drain-outbox task's table order (list entries, pins,
   * binder entries), before the offers. A drain batch holding one of these rows
   * can still deadlock with the user row's lock (docs/locking.md).
   */
  await tx
    .delete(objektListEntries)
    .where(
      inArray(
        objektListEntries.objektListId,
        tx.select({ id: objektLists.id }).from(objektLists).where(eq(objektLists.userId, userId)),
      ),
    );
  for (const link of unlinked) {
    await clearAddress(tx, link.address);
  }
  await tx
    .delete(binderEntries)
    .where(
      inArray(
        binderEntries.binderId,
        tx.select({ id: binders.id }).from(binders).where(eq(binders.userId, userId)),
      ),
    );

  await closeOpenOffers(tx, userId, { by: "deletion" });

  // reset-password and deletion tokens, whose value is the user id
  await tx.delete(authSchema.verification).where(eq(authSchema.verification.value, userId));

  await tx.delete(authSchema.user).where(eq(authSchema.user.id, userId));

  return unlinked;
}
