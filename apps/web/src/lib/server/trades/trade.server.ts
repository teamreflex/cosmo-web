import { isBanActive } from "@apollo/auth/guard";
import {
  cosmoAccounts,
  listDrainCursor,
  notifications,
  reports,
  tradeMessages,
  tradeOfferItems,
  tradeOffers,
  user,
} from "@apollo/database/web/schema";
import { bumpUpdatedAt, listingPoolState } from "@apollo/database/web/sql";
import type {
  DisputeReason,
  NewTradeNotification,
  TradeEvent as StoredTradeEvent,
  TradeSide,
} from "@apollo/database/web/types";
import {
  cancelRequestCleared,
  endedTradeColumns,
  leavingPicks,
  listingClosing,
  listingTransition,
  listingUnits,
  type PartyActionRefusal,
  type PartyFacts,
  type TradeEvent,
  tradeListingId,
  tradeListings,
  type TradeState,
  tradeState,
  transition,
} from "@apollo/trades/lifecycle";
import { DRAIN_CURSOR_NAME, isTimedOut } from "@apollo/trades/timers";
import { itemStatus } from "@apollo/trades/transfers";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";
import type { AuthErrorCode } from "../../universal/errors/auth";
import { ExpectedError } from "../../universal/errors/expected";
import type {
  ClaimTokenRefusal,
  TradeErrorCode,
} from "../../universal/errors/trades";
import type { ClaimerRefusal } from "../../universal/trade-listings";
import { db, type DbOrTx, type WebTx } from "../db";
import { isPostgresError } from "../util.server";
import type { TokenState } from "./holdings.server";
import { heldAddress, unheldRefusal } from "./poster.server";

export function refuseTrade(code: TradeErrorCode): never {
  throw new ExpectedError(code);
}

/**
 * Refuses a token the caller can't give, naming it and why, so the page can
 * say which serial to swap.
 */
export function refuseToken({ tokenId, reason }: ClaimTokenRefusal): never {
  throw new ExpectedError("claim_token_unavailable", { tokenId, reason });
}

// refuses a user whose account is gone or banned
export function refusePoster<
  T extends { banned: boolean; banExpires: Date | null },
>(row: T | undefined): asserts row is T {
  if (!row) {
    throw new ExpectedError("not_signed_in" satisfies AuthErrorCode);
  }
  if (isBanActive(row)) {
    throw new ExpectedError("forbidden" satisfies AuthErrorCode);
  }
}

/**
 * A user row a trade write has locked, with what the ban check reads.
 */
export type LockedUser = {
  id: string;
  banned: boolean;
  banExpires: Date | null;
};

/**
 * The claimer's COSMO address as stored, as their locked row and the links
 * read under its lock have it, or why they can't take part: an active ban,
 * or no longer holding the address they're held to.
 */
export function claimerLink(
  claimer: Pick<LockedUser, "banned" | "banExpires">,
  links: readonly { address: string }[],
  address: string,
):
  | { kind: "linked"; address: string }
  | {
      kind: "refused";
      refusal: "forbidden" | ReturnType<typeof unheldRefusal>;
    } {
  if (isBanActive(claimer)) return { kind: "refused", refusal: "forbidden" };
  const held = heldAddress(links, address);
  return held === undefined
    ? { kind: "refused", refusal: unheldRefusal(links) }
    : { kind: "linked", address: held };
}

/**
 * Why the claimer of an offer on a listing can't take part in it now
 * (claimerLink()), or null when they can. A claimer whose account is gone
 * holds no link.
 */
export function claimerRefusal(
  claimer:
    | (Pick<LockedUser, "banned" | "banExpires"> & {
        cosmoAccounts: readonly { address: string }[];
      })
    | null,
  address: string,
): ClaimerRefusal | null {
  if (claimer === null) return unheldRefusal([]);
  const link = claimerLink(claimer, claimer.cosmoAccounts, address);
  return link.kind === "refused" ? link.refusal : null;
}

/**
 * Locks the rows of the users a trade write involves, `FOR SHARE` unless
 * the caller writes them, in one statement ordered by id, before any trade
 * row, so the write can't interleave with a deletion or a ban. A user whose
 * account is gone has no row.
 */
export function lockParties(
  tx: WebTx,
  userIds: readonly (string | null)[],
  strength: "share" | "no key update" = "share",
): Promise<LockedUser[]> {
  return tx
    .select({ id: user.id, banned: user.banned, banExpires: user.banExpires })
    .from(user)
    .where(
      inArray(
        user.id,
        userIds.flatMap((id) => id ?? []),
      ),
    )
    .orderBy(asc(user.id))
    .for(strength);
}

/**
 * Every COSMO link of each user whose row the caller locked, by user id,
 * which keeps a link change, taking `FOR NO KEY UPDATE` on the user, from
 * committing before the write does. Read in a statement of its own once the
 * locks are held: a lock that waited on a relink re-reads only the user row,
 * so a link joined into the locking statement would still be the one from
 * before the wait. Returns a reader of one user's links, empty for an
 * unlinked user.
 */
export async function readLockedLinks(
  tx: WebTx,
  userIds: readonly (string | null)[],
) {
  const rows = await tx
    .select({
      userId: cosmoAccounts.userId,
      address: cosmoAccounts.address,
    })
    .from(cosmoAccounts)
    .where(
      inArray(
        cosmoAccounts.userId,
        userIds.flatMap((id) => id ?? []),
      ),
    );
  const links = Map.groupBy(
    rows.flatMap(({ userId, address }) =>
      userId === null ? [] : [{ userId, address }],
    ),
    (link) => link.userId,
  );
  return (userId: string | null) =>
    (userId === null ? undefined : links.get(userId)) ?? [];
}

/**
 * Locks a trade's row `FOR NO KEY UPDATE` and reads its items in id order,
 * with the state transitions take and the database's clock, which feedback's
 * window and a pending offer's expiry are judged by. Listings and missing
 * ids are not found.
 */
export async function lockTrade(tx: WebTx, tradeId: string) {
  const [row] = await tx
    .select({
      id: tradeOffers.id,
      status: tradeOffers.status,
      fromUserId: tradeOffers.fromUserId,
      toUserId: tradeOffers.toUserId,
      fromAddress: tradeOffers.fromAddress,
      toAddress: tradeOffers.toAddress,
      deadlineAt: tradeOffers.deadlineAt,
      expiresAt: tradeOffers.expiresAt,
      endedAt: tradeOffers.endedAt,
      cancelledBy: tradeOffers.cancelledBy,
      cancelRequestedBy: tradeOffers.cancelRequestedBy,
      proposedBy: tradeOffers.proposedBy,
      disputeReportId: tradeOffers.disputeReportId,
      paymentMethods: tradeOffers.paymentMethods,
      listingOption: tradeOffers.listingOption,
      units: tradeOffers.units,
      now: sql<Date>`now()`.mapWith(tradeOffers.endedAt),
    })
    .from(tradeOffers)
    .where(and(eq(tradeOffers.id, tradeId), eq(tradeOffers.kind, "trade")))
    .for("no key update");
  if (!row) refuseTrade("trade_not_found");

  const items = await tx
    .select({
      id: tradeOfferItems.id,
      kind: tradeOfferItems.kind,
      sender: tradeOfferItems.sender,
      tokenId: tradeOfferItems.tokenId,
      listingId: tradeOfferItems.listingId,
      transferredAt: tradeOfferItems.transferredAt,
      substituteTokenId: tradeOfferItems.substituteTokenId,
      markedPaidAt: tradeOfferItems.markedPaidAt,
      confirmedAt: tradeOfferItems.confirmedAt,
      amount: tradeOfferItems.amount,
      currency: tradeOfferItems.currency,
      method: tradeOfferItems.method,
    })
    .from(tradeOfferItems)
    .where(eq(tradeOfferItems.offerId, tradeId))
    .orderBy(asc(tradeOfferItems.id));
  return { ...row, items, state: tradeState(row, items) };
}

export type LockedTrade = Awaited<ReturnType<typeof lockTrade>>;

/**
 * The trade's parties, pinned addresses, token ids, listing (null for a direct offer) and listing
 * option, read without a lock, when the caller is one of them.
 * Anything else, a listing included, is not found.
 * A trade's addresses, option and items never change; its status and proposer are as of the read,
 * so a caller can refuse early what its locked recheck would refuse anyway.
 */
export async function partyTrade(userId: string, tradeId: string) {
  const trade = await db.query.tradeOffers.findFirst({
    where: {
      id: tradeId,
      kind: "trade",
      OR: [{ fromUserId: userId }, { toUserId: userId }],
    },
    columns: {
      status: true,
      proposedBy: true,
      fromUserId: true,
      toUserId: true,
      fromAddress: true,
      toAddress: true,
      listingOption: true,
    },
    with: { items: { columns: { tokenId: true, listingId: true } } },
  });
  if (!trade) refuseTrade("trade_not_found");
  return {
    status: trade.status,
    proposedBy: trade.proposedBy,
    fromUserId: trade.fromUserId,
    toUserId: trade.toUserId,
    fromAddress: trade.fromAddress,
    toAddress: trade.toAddress,
    tokenIds: trade.items.flatMap((item) => item.tokenId ?? []),
    listingId: tradeListingId(trade.items),
    listingOption: trade.listingOption,
  };
}

/**
 * Locks a party action's users, `FOR SHARE` unless the action starts a live
 * trade or creates one, then its trade, refusing a caller whose account is
 * gone or banned. The caller's side comes from the session.
 */
export async function lockPartyTrade(
  tx: WebTx,
  userId: string,
  tradeId: string,
  parties: { fromUserId: string | null; toUserId: string | null },
  strength: "share" | "no key update" = "share",
) {
  const users = await lockParties(
    tx,
    [parties.fromUserId, parties.toUserId],
    strength,
  );
  refusePoster(users.find((row) => row.id === userId));
  const trade = await lockTrade(tx, tradeId);
  const by: TradeSide = trade.fromUserId === userId ? "from" : "to";
  return { users, trade, by };
}

/**
 * Whether the trade's deadline has passed the drain's watermark, after which
 * a party can't cancel or dispute it, since the timers end it instead.
 */
export async function isDue(tx: WebTx, trade: LockedTrade) {
  return (
    trade.deadlineAt !== null &&
    isTimedOut(trade.deadlineAt, await readWatermark(tx))
  );
}

// whether an accepted trade's deadline passed the drain's watermark; a disputed trade's clock is stopped
export async function isPastDeadline(tx: WebTx, trade: LockedTrade) {
  return trade.state.status === "accepted" && (await isDue(tx, trade));
}

/**
 * What a party's cancel or request is judged by beyond the trade's row:
 * whether its deadline passed, and whether a token reached its receiver
 * before the drain recorded it, from the indexer read made before the
 * transaction.
 */
export async function partyFacts(
  tx: WebTx,
  trade: LockedTrade,
  tokens: ReadonlyMap<number, TokenState>,
): Promise<PartyFacts> {
  return {
    deadlinePassed: await isPastDeadline(tx, trade),
    arrived: trade.items.some((item) => {
      const token =
        item.tokenId === null ? undefined : tokens.get(item.tokenId);
      return (
        itemStatus(item, token?.kind === "found" ? token : undefined, {
          status: trade.state.status,
          fromAddress: trade.fromAddress,
          toAddress: trade.toAddress,
        }) === "arrived"
      );
    }),
  };
}

/**
 * What a refused party action answers. The refusals a cancel or dispute
 * can't reach read as the trade having changed.
 */
export const partyRefusals = {
  wrong_status: "trade_status_changed",
  deadline_passed: "trade_deadline_passed",
  already_started: "trade_cancel_started",
  payment_due: "trade_cancel_payment_due",
  wrong_party: "trade_status_changed",
  already_done: "trade_status_changed",
  no_such_item: "trade_status_changed",
  // the page offered a request that moved on: refetch into what it is now
  cancel_not_needed: "trade_status_changed",
  cancel_requested: "trade_status_changed",
  no_cancel_request: "trade_status_changed",
  transfer_pending: "trade_transfer_pending",
} as const satisfies Record<PartyActionRefusal, TradeErrorCode>;

/**
 * A party's answer to a locked pending offer, refused the way a cancel is
 * when the offer has moved on, then once its 72 hours have passed on the
 * database's clock, which is the boundary trade-timers expires it at.
 * Returns the state the offer moves to.
 */
export function answerOffer(
  trade: LockedTrade,
  event: Extract<
    TradeEvent,
    { type: "accept" | "decline" | "counter" | "withdraw" }
  >,
) {
  const result = transition(trade.state, event);
  if (!result.ok) refuseTrade(partyRefusals[result.reason]);
  if (
    trade.expiresAt !== null &&
    trade.expiresAt.getTime() <= trade.now.getTime()
  ) {
    refuseTrade("offer_expired");
  }
  return result.trade;
}

// runs a write, turning a clash on the unique index `index` into `refusal`
export async function refuseClash(
  write: PromiseLike<unknown>,
  index: string,
  refusal: TradeErrorCode,
) {
  try {
    await write;
  } catch (error) {
    if (isPostgresError(error, "23505", index)) refuseTrade(refusal);
    throw error;
  }
}

/**
 * Runs a write that makes trade items live, turning a clash on the
 * live-token index (a token another trade made live after the checks read
 * it) into `refusal`.
 */
export function refuseLiveClash(
  write: PromiseLike<unknown>,
  refusal: TradeErrorCode,
) {
  return refuseClash(write, "trade_offer_items_live_token_idx", refusal);
}

/**
 * The drain's chain-time watermark, which deadlines are judged against, or
 * null before the drain has stamped one.
 */
async function readWatermark(executor: DbOrTx) {
  const [cursor] = await executor
    .select({ chainTime: listDrainCursor.chainTime })
    .from(listDrainCursor)
    .where(eq(listDrainCursor.name, DRAIN_CURSOR_NAME));
  return cursor?.chainTime ?? null;
}

/**
 * Updates a locked trade's row, guarded on the status it was locked in. The
 * lock means nothing else can have changed it, so a miss is a bug.
 */
export async function updateLockedTrade(
  tx: WebTx,
  trade: LockedTrade,
  set: PgUpdateSetSource<typeof tradeOffers>,
) {
  const [updated] = await tx
    .update(tradeOffers)
    .set(set)
    .where(
      and(
        eq(tradeOffers.id, trade.id),
        eq(tradeOffers.status, trade.state.status),
      ),
    )
    .returning({ id: tradeOffers.id });
  if (!updated) throw new Error("Trade changed under its lock");
}

/**
 * Ends a locked trade in the state a transition returned: its row and its
 * items' reservations, then the listings its poster's objekts came from,
 * locked in id order. A completed trade's objekts leave each listing's
 * pool, since they were given, and stay on it as history (`left_at`); a
 * cancelled one's are free in the pool again. Each listing then closes if its pool can no longer make a unit
 * (closeSpentListings). `users` are the parties the caller locked, the
 * poster among them.
 */
export async function endTrade(
  tx: WebTx,
  trade: LockedTrade,
  next: TradeState,
  users: readonly LockedUser[],
) {
  await updateLockedTrade(tx, trade, {
    ...endedTradeColumns(next),
    endedAt: sql`now()`,
  });
  await tx
    .update(tradeOfferItems)
    .set({ live: false })
    .where(
      and(
        eq(tradeOfferItems.offerId, trade.id),
        eq(tradeOfferItems.live, true),
      ),
    );

  const listings = tradeListings(trade.items);
  if (listings.size === 0) return;
  await tx
    .select({ id: tradeOffers.id })
    .from(tradeOffers)
    .where(inArray(tradeOffers.id, [...listings.keys()]))
    .orderBy(asc(tradeOffers.id))
    .for("no key update");
  const picks =
    next.status === "completed"
      ? leavingPicks(trade.items, await pooledSubstitutes(tx, trade.items))
      : [];
  if (picks.length > 0) {
    await tx
      .update(tradeOfferItems)
      .set({ leftAt: sql`now()` })
      .where(
        and(
          or(
            ...picks.map(([listingId, tokenIds]) =>
              and(
                eq(tradeOfferItems.offerId, listingId),
                inArray(tradeOfferItems.tokenId, tokenIds),
              ),
            ),
          ),
          isNull(tradeOfferItems.leftAt),
        ),
      );
  }
  await closeSpentListings(tx, [...listings.keys()], users);
}

/**
 * The pool rows, among the listings a trade's picks came from, holding a
 * copy its receiver accepted in place of a pick (leavingPicks()).
 */
async function pooledSubstitutes(tx: WebTx, items: LockedTrade["items"]) {
  const pools = items.flatMap(({ listingId, substituteTokenId }) =>
    listingId !== null && substituteTokenId !== null
      ? [
          and(
            eq(tradeOfferItems.offerId, listingId),
            eq(tradeOfferItems.tokenId, substituteTokenId),
          ),
        ]
      : [],
  );
  if (pools.length === 0) return [];
  return tx
    .select({
      offerId: tradeOfferItems.offerId,
      tokenId: tradeOfferItems.tokenId,
    })
    .from(tradeOfferItems)
    .where(or(...pools));
}

/**
 * Closes the open listings among `listingIds` that have no live trade left
 * and whose pool can no longer make a unit, filled when one of their trades
 * completed, else broken, or that bought all their units, filled
 * (listingClosing). The caller holds their locks and
 * their posters', among `users`. A broken one's poster hears
 * `listing_closed`, naming no token, since no single one broke it.
 */
async function closeSpentListings(
  tx: WebTx,
  listingIds: readonly string[],
  users: readonly LockedUser[],
) {
  const listings = await tx
    .select({
      id: tradeOffers.id,
      fromUserId: tradeOffers.fromUserId,
      unitSize: tradeOffers.unitSize,
      maxUnits: tradeOffers.maxUnits,
      ...listingPoolState,
    })
    .from(tradeOffers)
    .where(
      and(
        inArray(tradeOffers.id, [...listingIds]),
        eq(tradeOffers.kind, "listing"),
        eq(tradeOffers.status, "open"),
      ),
    );
  const closing = Map.groupBy(
    listings.flatMap((listing) => {
      const event = listingClosing({
        ...listing,
        units: listingUnits(listing),
      });
      return event === null
        ? []
        : [{ id: listing.id, fromUserId: listing.fromUserId, event }];
    }),
    ({ event }) => event,
  );
  for (const [event, closed] of closing) {
    const { from, to } = listingTransition(event);
    await tx
      .update(tradeOffers)
      .set({ status: to, endedAt: sql`now()`, updatedAt: bumpUpdatedAt })
      .where(
        and(
          inArray(
            tradeOffers.id,
            closed.map(({ id }) => id),
          ),
          inArray(tradeOffers.status, [...from]),
        ),
      );
  }
  await notifyEach(
    tx,
    (closing.get("break") ?? []).flatMap(({ id, fromUserId }) => {
      const recipient = users.find((row) => row.id === fromUserId);
      return recipient === undefined
        ? []
        : [
            {
              recipient,
              notification: {
                type: "listing_closed",
                offerId: id,
                actorId: null,
                tokenId: null,
              } satisfies NewTradeNotification,
            },
          ];
    }),
  );
}

/**
 * A dispute a party opens, or one a ban files as staff.
 */
type Dispute = { reporterId: string; note: string | null } & (
  | { by: TradeSide; reason: DisputeReason }
  | { by: "staff"; reason: "party_banned" }
);

/**
 * Clears a waiting request to cancel once an item moved on under it, with
 * the timeline event that says why, so nobody agrees to a cancel asked of a
 * different trade. A trade that ended clears it with its status instead.
 */
export async function clearCancelRequest(
  tx: WebTx,
  trade: LockedTrade,
  next: TradeState,
) {
  if (!cancelRequestCleared(trade.state, next)) return;
  await updateLockedTrade(tx, trade, {
    cancelRequestedBy: null,
    updatedAt: bumpUpdatedAt,
  });
  await insertTradeEvent(tx, trade.id, { type: "cancel_request_cleared" });
}

/**
 * Files a trade report on a locked accepted trade and freezes the trade
 * under it: it becomes disputed, and its deadline stops counting until
 * staff act. Posts the timeline event and notifies `recipients`, the
 * parties who didn't open it. Returns the report's id.
 */
export async function disputeTrade(
  tx: WebTx,
  trade: LockedTrade,
  recipients: readonly LockedUser[],
  dispute: Dispute,
) {
  const [report] = await tx
    .insert(reports)
    .values({
      reporterId: dispute.reporterId,
      reason: dispute.reason,
      note: dispute.note,
      targetType: "trade",
      targetId: trade.id,
    })
    .returning({ id: reports.id });
  if (!report) throw new Error("Report insert returned no row");

  await updateLockedTrade(tx, trade, {
    status: "disputed",
    disputeReportId: report.id,
    // a ban leaves the trade to staff, so the parties can't agree it away
    ...(dispute.by === "staff" && { cancelRequestedBy: null }),
  });
  await insertTradeEvent(
    tx,
    trade.id,
    dispute.by === "staff"
      ? { type: "disputed", by: dispute.by, reportId: report.id }
      : {
          type: "disputed",
          by: dispute.by,
          reportId: report.id,
          reason: dispute.reason,
        },
  );
  await notifyUsers(tx, recipients, {
    type: "trade_disputed",
    offerId: trade.id,
    actorId: dispute.by === "staff" ? null : dispute.reporterId,
    tokenId: null,
  });
  return report.id;
}

/**
 * Appends a timeline event to the trade's message stream.
 */
export async function insertTradeEvent(
  tx: WebTx,
  tradeId: string,
  event: StoredTradeEvent,
) {
  await tx.insert(tradeMessages).values({ tradeId, kind: "event", event });
}

/**
 * Notifies each recipient about a trade or listing, skipping anyone with an
 * active ban. The recipients are rows the caller has locked, so the ban
 * can't change before commit.
 */
export function notifyUsers(
  tx: WebTx,
  recipients: readonly LockedUser[],
  notification: NewTradeNotification,
) {
  return notifyEach(
    tx,
    recipients.map((recipient) => ({ recipient, notification })),
  );
}

/**
 * Inserts notifications that differ per recipient in one statement, as
 * notifyUsers() does one.
 */
export async function notifyEach(
  tx: WebTx,
  notices: readonly {
    recipient: LockedUser;
    notification: NewTradeNotification;
  }[],
) {
  const values = notices.flatMap(({ recipient, notification }) =>
    isBanActive(recipient) ? [] : [{ ...notification, userId: recipient.id }],
  );
  if (values.length > 0) await tx.insert(notifications).values(values);
}
