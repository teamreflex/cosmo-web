import {
  listDrainCursor,
  lockedObjekts,
  tradeOfferItems,
  tradeOffers,
} from "@apollo/database/web/schema";
import type {
  ReportStatus,
  TradeEvent,
  TradeOfferItem,
  TradeSide,
} from "@apollo/database/web/types";
import {
  isOpenTrade,
  tradeListingId,
  tradeParts,
  type TradeState,
  tradeState,
} from "@apollo/trades/lifecycle";
import { parsePaymentItem } from "@apollo/trades/payment";
import { DRAIN_CURSOR_NAME, isTimedOut } from "@apollo/trades/timers";
import { itemStatus, paymentStatus } from "@apollo/trades/transfers";
import { and, eq, isNull, sql } from "drizzle-orm";
import {
  toFeedbackRep,
  tradeFeedbackView,
  type VisibleFeedbackRow,
} from "../../universal/feedback";
import {
  offerCloser,
  substituteSource,
  type TradeDispute,
  type TradeItemView,
  type TradeNamedItem,
  type TradeParty,
  type TradePartyName,
  type TradeStage,
  type TradeSubstitute,
  type TradeView,
} from "../../universal/trades";
import { type ServerUser, toPublicUser } from "../auth.server";
import { fetchKnownAddresses } from "../cosmo-accounts.server";
import { db } from "../db";
import { readUserReps } from "../feedback.server";
import { readIndexed } from "./feed.server";
import type { TokenState } from "./holdings.server";

/**
 * A trade's payment as its page shows it (TradePaymentView), and the
 * methods it may arrive by, which the trade took from its listing when
 * claimed.
 */
function paymentViewOf(
  items: readonly TradeOfferItem[],
  paymentMethods: TradeView["paymentMethods"],
  state: TradeState,
): Pick<TradeView, "payment" | "paymentMethods"> {
  const row = items.find((item) => item.kind === "payment");
  if (row === undefined) return { payment: null, paymentMethods: [] };
  const payment = parsePaymentItem(row);
  return {
    payment: {
      ...payment,
      status: paymentStatus(payment.progress.stage, state.status),
    },
    paymentMethods,
  };
}

/**
 * The copy an item's receiver accepted in place of its pinned token, with
 * its serial and where it came from, or null for an item without one.
 */
function substituteView(
  item: Pick<TradeOfferItem, "sender" | "substituteTokenId" | "substituteFrom">,
  states: ReadonlyMap<number, TokenState>,
  known: ReadonlyMap<string, { username: string }>,
  addresses: Record<TradeSide, string | null>,
): TradeSubstitute | null {
  if (item.substituteTokenId === null || item.substituteFrom === null) {
    return null;
  }
  const token = states.get(item.substituteTokenId);
  return {
    tokenId: item.substituteTokenId,
    serial: token?.kind === "found" ? token.serial : null,
    from: substituteSource(item.substituteFrom, addresses[item.sender], known),
  };
}

/**
 * The drain's watermark as a scalar subquery, so a trade read gets it in
 * the same statement.
 */
export const watermarkExtra = () =>
  sql<Date | null>`(select ${listDrainCursor.chainTime} from ${listDrainCursor} where ${listDrainCursor.name} = ${DRAIN_CURSOR_NAME})`.mapWith(
    listDrainCursor.chainTime,
  );

/**
 * One side as a trade shows it. A deleted party's pinned address may since
 * belong to someone else, so neither its name nor its rating is shown.
 */
export function toTradeParty(
  userId: string | null,
  user: ServerUser | null,
  cosmo: { username: string } | null,
  stats: Parameters<typeof toFeedbackRep>[0],
): TradeParty {
  const party = toPartyName(userId, user, cosmo);
  return { ...party, rep: party.user === null ? null : toFeedbackRep(stats) };
}

// one side's name without its rating, for lists that don't show ratings
export function toPartyName(
  userId: string | null,
  user: ServerUser | null,
  cosmo: { username: string } | null,
): TradePartyName {
  return userId === null || user === null
    ? { user: null, cosmoUsername: null }
    : { user: toPublicUser(user), cosmoUsername: cosmo?.username ?? null };
}

/**
 * Whether an accepted trade's deadline has passed the drain's watermark, so
 * its parties can no longer act.
 */
export function deadlinePassed(
  state: TradeState,
  deadlineAt: Date,
  watermark: Date | null,
) {
  return state.status === "accepted" && isTimedOut(deadlineAt, watermark);
}

/**
 * The dispute that froze a disputed trade, from its events, newest last.
 * Null for any other status.
 */
export function tradeDispute(
  state: TradeState,
  events: readonly { createdAt: Date; event: TradeEvent | null }[],
): TradeDispute | null {
  if (state.status !== "disputed") return null;
  for (const { createdAt, event } of events.toReversed()) {
    if (event?.type === "disputed") return { at: createdAt, event };
  }
  return null;
}

// what a party's trade page reads of each rating
const feedbackColumns = {
  id: true,
  raterSide: true,
  rating: true,
  comment: true,
  createdAt: true,
  removedAt: true,
} as const satisfies Record<keyof VisibleFeedbackRow, true>;

/**
 * Who reads a trade: a signed-in user, or staff reading it from a report.
 */
type TradeReader = { kind: "user"; userId: string } | { kind: "staff" };

/**
 * The reader against the trade's parties. A user who is a party reads it as
 * one even when they are staff. A user whose linked COSMO account is pinned
 * on the trade without being a party deleted the account that was, so the
 * trade is still their own, never one to read as staff. Anyone else reads
 * it as staff, and the caller decides whether they may.
 */
type TradeReadViewer =
  { kind: "party"; side: TradeSide } | { kind: "former" } | { kind: "staff" };

function tradeReadViewer(
  reader: TradeReader,
  row: {
    fromUserId: string | null;
    toUserId: string | null;
    fromCosmo: { userId: string | null } | null;
    toCosmo: { userId: string | null } | null;
  },
): TradeReadViewer {
  if (reader.kind === "staff") return { kind: "staff" };
  if (row.fromUserId === reader.userId) return { kind: "party", side: "from" };
  if (row.toUserId === reader.userId) return { kind: "party", side: "to" };
  return row.fromCosmo?.userId === reader.userId ||
    row.toCosmo?.userId === reader.userId
    ? { kind: "former" }
    : { kind: "staff" };
}

/**
 * A trade as its page shows it, with its dispute report for staff and who
 * reads it, or null when the id isn't a trade. A direct offer that was
 * never accepted is on its offer stage, with the ban or deletion that
 * closed it, if one did, and the counter that ended it, if any, read by its
 * id with its own items and whether it still waits for an answer; anything
 * accepted is on its trade stage. Each unsent item's status comes from its
 * token's owner in the indexer while the trade is pending or live. The
 * drain's watermark comes back with the row, in one statement.
 */
export async function readTradeView(
  tradeId: string,
  reader: TradeReader,
): Promise<{
  trade: TradeView;
  disputeReport: { id: string; status: ReportStatus } | null;
  viewer: TradeReadViewer;
} | null> {
  const row = await db.query.tradeOffers.findFirst({
    where: { id: tradeId, kind: "trade" },
    columns: {
      id: true,
      status: true,
      fromUserId: true,
      toUserId: true,
      fromAddress: true,
      toAddress: true,
      cancelledBy: true,
      cancelRequestedBy: true,
      proposedBy: true,
      deadlineAt: true,
      expiresAt: true,
      endedAt: true,
      parentId: true,
      paymentMethods: true,
    },
    extras: {
      watermark: watermarkExtra,
      now: () => sql<Date>`now()`.mapWith(tradeOffers.endedAt),
      /**
       * The tokens of unsent items that their sender has locked in Apollo
       * at their pinned address, which the page marks. COSMO ignores the
       * lock, so it changes nothing else.
       */
      lockedTokenIds: (t) =>
        sql<number[]>`array(${db
          .select({ tokenId: tradeOfferItems.tokenId })
          .from(tradeOfferItems)
          .innerJoin(
            lockedObjekts,
            and(
              eq(lockedObjekts.tokenId, tradeOfferItems.tokenId),
              eq(lockedObjekts.locked, true),
              eq(
                lockedObjekts.address,
                sql`case ${tradeOfferItems.sender} when 'from' then ${t.fromAddress} else ${t.toAddress} end`,
              ),
            ),
          )
          .where(
            and(
              eq(tradeOfferItems.offerId, t.id),
              isNull(tradeOfferItems.transferredAt),
            ),
          )})`,
    },
    with: {
      items: { orderBy: { id: "asc" } },
      /**
       * A party's own rating, and the other party's while no moderator
       * removed it. Staff read none.
       */
      feedback: {
        columns: feedbackColumns,
        where: {
          RAW: (t) =>
            reader.kind === "staff"
              ? sql`false`
              : sql`${t.fromUserId} = ${reader.userId} or ${t.removedAt} is null`,
        },
      },
      messages: {
        where: { kind: "event" },
        columns: { id: true, event: true, createdAt: true },
        orderBy: { id: "asc" },
      },
      // both parties' users, and the COSMO accounts behind their pinned addresses
      fromUser: true,
      toUser: true,
      fromCosmo: { columns: { username: true, userId: true } },
      toCosmo: { columns: { username: true, userId: true } },
      disputeReport: { columns: { id: true, status: true } },
    },
  });
  if (!row) return null;

  const events = row.messages.flatMap(({ id, createdAt, event }) =>
    event === null ? [] : [{ id, createdAt, event }],
  );
  // the counter that ended an offer, with its status and the objekts it swaps in
  const countered = events
    .flatMap(({ event }) => (event.type === "countered" ? [event] : []))
    .at(-1);
  const counter =
    countered === undefined
      ? undefined
      : await db.query.tradeOffers.findFirst({
          where: { id: countered.counterId },
          columns: { status: true },
          with: {
            items: {
              columns: { tokenId: true, slug: true },
              orderBy: { id: "asc" },
            },
          },
        });

  // every objekt either offer names, with its serial and collection from the indexer
  const objekts = [...row.items, ...(counter?.items ?? [])];
  const indexed = await readIndexed(
    [...new Set(objekts.flatMap((item) => item.slug ?? []))],
    [
      ...new Set([
        ...objekts.flatMap((item) => item.tokenId ?? []),
        ...row.items.flatMap((item) => item.substituteTokenId ?? []),
      ]),
    ],
  );
  // the accounts behind the addresses accepted copies came from
  const known = await fetchKnownAddresses(
    row.items.flatMap((item) => item.substituteFrom ?? []),
  );
  // both parties' feedback over the accounts they link now, for their badges
  const reps = await readUserReps(
    [row.fromUserId, row.toUserId].flatMap((id) => id ?? []),
  );
  const toNamedItem = (item: {
    tokenId: number | null;
    slug: string | null;
  }): TradeNamedItem => {
    const token =
      item.tokenId === null ? undefined : indexed.states.get(item.tokenId);
    return {
      tokenId: item.tokenId,
      slug: item.slug,
      serial: token?.kind === "found" ? token.serial : null,
      collection:
        item.slug === null
          ? null
          : (indexed.collections.get(item.slug) ?? null),
    };
  };

  const viewer = tradeReadViewer(reader, row);
  const state = tradeState(row, row.items);

  // a trade gets its deadline when it's accepted; until then it's an offer
  let stage: TradeStage;
  if (row.deadlineAt !== null) {
    stage = {
      stage: "trade",
      proposedBy: row.proposedBy,
      deadlineAt: row.deadlineAt,
      deadlinePassed: deadlinePassed(state, row.deadlineAt, row.watermark),
    };
  } else if (row.expiresAt !== null && row.proposedBy !== null) {
    stage = {
      stage: "offer",
      proposedBy: row.proposedBy,
      expiresAt: row.expiresAt,
      closer:
        events
          .map(({ event }) => offerCloser(event))
          .find((by) => by !== null) ?? null,
      counter:
        countered === undefined
          ? null
          : {
              id: countered.counterId,
              pending: counter?.status === "pending",
              items: (counter?.items ?? []).map(toNamedItem),
            },
    };
  } else {
    throw new Error("offer without an expiry or a proposer");
  }

  const listingId = tradeListingId(row.items);

  const trade: TradeView = {
    ...stage,
    id: row.id,
    ...paymentViewOf(row.items, row.paymentMethods, state),
    state,
    parts: tradeParts(row.items),
    endedAt: row.endedAt,
    dispute: tradeDispute(state, events),
    listingId,
    parentId: row.parentId,
    parties: {
      from: toTradeParty(
        row.fromUserId,
        row.fromUser,
        row.fromCosmo,
        row.fromUserId === null ? undefined : reps.get(row.fromUserId),
      ),
      to: toTradeParty(
        row.toUserId,
        row.toUser,
        row.toCosmo,
        row.toUserId === null ? undefined : reps.get(row.toUserId),
      ),
    },
    items: row.items.flatMap((item, index): TradeItemView[] => {
      if (item.kind === "payment") return [];
      const token =
        item.tokenId === null ? undefined : indexed.states.get(item.tokenId);
      return [
        {
          ...toNamedItem(item),
          id: item.id,
          index,
          sender: item.sender,
          transferredAt: item.transferredAt,
          txHash: item.txHash,
          substitute: substituteView(item, indexed.states, known, {
            from: row.fromAddress,
            to: row.toAddress,
          }),
          locked:
            isOpenTrade(state.status) &&
            item.tokenId !== null &&
            row.lockedTokenIds.includes(item.tokenId),
          status: itemStatus(
            item,
            token?.kind === "found" ? token : undefined,
            {
              status: state.status,
              fromAddress: row.fromAddress,
              toAddress: row.toAddress,
            },
          ),
        },
      ];
    }),
    events,
    feedback:
      viewer.kind === "party"
        ? tradeFeedbackView({
            state,
            side: viewer.side,
            endedAt: row.endedAt,
            now: row.now,
            rows: row.feedback,
            counterpartExists:
              (viewer.side === "from" ? row.toUser : row.fromUser) !== null,
          })
        : { state: "none" },
  };
  return { trade, disputeReport: row.disputeReport, viewer };
}
