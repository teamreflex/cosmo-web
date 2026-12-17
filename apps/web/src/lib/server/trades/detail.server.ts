import { sum } from "@/lib/utils";
import {
  cosmoAccounts,
  tradeOfferItems,
  tradeOffers,
} from "@apollo/database/web/schema";
import { listingTakenUnits } from "@apollo/database/web/sql";
import {
  openTradeStatuses,
  type TradeOfferItem,
  type TradeOfferStatus,
} from "@apollo/database/web/types";
import {
  allocateUnits,
  fitsWant,
  type UnitsRoom,
} from "@apollo/trades/allocate";
import { MAX_TOTAL_WANTED } from "@apollo/trades/caps";
import { nextStep, tradeParts, tradeState } from "@apollo/trades/lifecycle";
import {
  and,
  type AnyColumn,
  count,
  desc,
  EmptyFilter,
  eq,
  exists,
  sql,
} from "drizzle-orm";
import { alias, QueryBuilder } from "drizzle-orm/pg-core";
import { holdsAddress } from "../../universal/cosmo-accounts";
import { toFeedbackRep } from "../../universal/feedback";
import {
  type CandidateOption,
  type CandidateRow,
  type EndedOfferStatus,
  type ListingItem,
  type ListingOfferSummary,
  type ListingOption,
  type ListingSize,
  listingSize,
  listingStateSchema,
  listingStop,
  type ListingTrade,
  type ListingViewer,
  offerRefusal,
  poolAvailability,
  type PosterRefusal,
  storedObjektItemSchema,
  type TradeListing,
  tradeOption,
  tradePayment,
  type TradeRatio,
} from "../../universal/trade-listings";
import { toPublicUser } from "../auth.server";
import { getCosmoLinks } from "../cosmo-accounts.server";
import { db } from "../db";
import { readUserReps, type UserFeedbackTotals } from "../feedback.server";
import {
  feedItem,
  hydrateListings,
  poolFlags,
  poolItemExtras,
  readIndexed,
  storedWants,
} from "./feed.server";
import { readCandidates, readSharedTokenFlags } from "./holdings.server";
import { heldAddress, partyLinksColumns, posterRefusal } from "./poster.server";
import {
  deadlinePassed,
  toTradeParty,
  tradeDispute,
  watermarkExtra,
} from "./trade-view.server";
import { claimerLink } from "./trade.server";

const qb = new QueryBuilder();

const listingTrade = alias(tradeOffers, "listing_trade");

// the listing's completed trades, each keeping the listing's id on the poster's items
function completedFromListing(listingId: AnyColumn) {
  return and(
    eq(listingTrade.kind, "trade"),
    eq(listingTrade.status, "completed"),
    exists(
      qb
        .select({ id: tradeOfferItems.id })
        .from(tradeOfferItems)
        .where(
          and(
            eq(tradeOfferItems.offerId, listingTrade.id),
            eq(tradeOfferItems.listingId, listingId),
          ),
        ),
    ),
  );
}

/**
 * Relational extras that read what a filled listing's state names: how many
 * of its trades completed and the COSMO account behind the latest one's
 * claimer address. Only a filled listing runs them; any other reads 0 and
 * null.
 */
const listingStateExtras = {
  completedTrades: (t: { id: AnyColumn; status: AnyColumn }) =>
    sql<number>`coalesce(case when ${t.status} = 'filled' then (${qb
      .select({ trades: count() })
      .from(listingTrade)
      .where(completedFromListing(t.id))}) end, 0)::int`.mapWith(Number),
  completedBy: (t: { id: AnyColumn; status: AnyColumn }) =>
    sql<string | null>`case when ${t.status} = 'filled' then (${qb
      .select({ username: cosmoAccounts.username })
      .from(listingTrade)
      .leftJoin(
        cosmoAccounts,
        eq(cosmoAccounts.address, listingTrade.toAddress),
      )
      .where(completedFromListing(t.id))
      .orderBy(desc(listingTrade.endedAt), desc(listingTrade.id))
      .limit(1)}) end`,
};

/**
 * The listing's state, from its row read with listingStateExtras.
 */
function toListingState(listing: {
  status: TradeOfferStatus;
  endedAt: Date | null;
  completedTrades: number;
  completedBy: string | null;
}) {
  return listingStateSchema.parse({
    status: listing.status,
    endedAt: listing.endedAt,
    counterparty: listing.completedBy,
    trades: listing.completedTrades,
  });
}

/**
 * A listing's public detail, or null when the id isn't a listing, with the poster's side of the
 * row that the viewer's read judges claims by.
 * One statement reads the listing, its pool's flags and a filled one's state, one indexer
 * statement its objekts.
 * It never names who holds a claim: no claimer id, address or tokens, only that an objekt is in a
 * trade.
 */
export async function readPublicListing(listingId: string): Promise<{
  listing: TradeListing;
  poster: {
    userId: string | null;
    address: string;
    /** how the poster's account refuses their accepts, when it stops any claim */
    refusal: PosterRefusal | null;
  };
} | null> {
  const row = await db.query.tradeOffers.findFirst({
    where: { id: listingId, kind: "listing" },
    columns: {
      id: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      bumpedAt: true,
      endedAt: true,
      note: true,
      fromUserId: true,
      fromAddress: true,
      unitSize: true,
      maxUnits: true,
      paymentSide: true,
      paymentMethods: true,
      offers: true,
    },
    extras: {
      ...listingStateExtras,
      taken: (t) => listingTakenUnits(t),
    },
    with: {
      items: { orderBy: { id: "asc" }, extras: poolItemExtras },
      wants: storedWants,
      fromUser: { with: { cosmoAccounts: partyLinksColumns } },
      fromCosmo: { columns: { username: true } },
    },
  });
  if (!row) return null;
  const units = listingSize(row);

  const [
    {
      listings: [listing],
      states,
    },
    reps,
  ] = await Promise.all([
    hydrateListings([row]),
    readUserReps([row.fromUserId].flatMap((id) => id ?? [])),
  ]);
  if (!listing) return null;
  const state = toListingState(row);
  const flags = poolFlags(row.items);
  // an objekt that left and was offered again shows once, as its latest row
  const latest = new Map(
    listing.items.map((item, index) => [item.tokenId, index]),
  );
  const items = listing.items.flatMap((item, index): ListingItem[] =>
    latest.get(item.tokenId) === index
      ? [
          {
            ...item,
            availability: poolAvailability(
              {
                tokenId: item.tokenId,
                leftAt: row.items[index]?.leftAt ?? null,
              },
              states.get(item.tokenId),
              listing.fromAddress,
              flags,
            ),
          },
        ]
      : [],
  );
  const refusal = posterRefusal(listing.fromUser, listing.fromAddress);
  return {
    listing: {
      id: listing.id,
      createdAt: listing.createdAt,
      updatedAt: listing.updatedAt,
      bumpedAt: listing.bumpedAt,
      note: listing.note,
      poster: listing.fromUser && toPublicUser(listing.fromUser),
      cosmoUsername: listing.fromCosmo?.username ?? null,
      rep: listing.fromUser && toFeedbackRep(reps.get(listing.fromUser.id)),
      units,
      items,
      options: listing.options,
      state,
      // only an open listing can be claimed, so only an open one is judged
      stop:
        state.status === "open"
          ? listingStop(items, units, refusal !== null)
          : null,
    },
    poster: {
      userId: row.fromUserId,
      address: row.fromAddress,
      refusal,
    },
  };
}

/**
 * The trades from a listing that got under way, newest first: the pending
 * offers on it and every trade a claim or an accepted offer started, so an
 * offer that was declined, withdrawn, expired or went stale never shows.
 * Each comes with its items in id order and its claimer: their user and
 * COSMO links, and the COSMO account behind the address it pinned. A
 * disputed one comes with the event that froze it, and each with the
 * drain's watermark, which says whether an accepted one's deadline has
 * passed.
 */
function readListingTrades(listingId: string) {
  return db.query.tradeOffers.findMany({
    where: {
      kind: "trade",
      OR: [{ status: "pending" }, { acceptedAt: { isNotNull: true } }],
      items: { listingId },
    },
    columns: {
      id: true,
      status: true,
      cancelledBy: true,
      cancelRequestedBy: true,
      proposedBy: true,
      toUserId: true,
      toAddress: true,
      listingOption: true,
      units: true,
      acceptedAt: true,
      deadlineAt: true,
      expiresAt: true,
      endedAt: true,
    },
    extras: { watermark: watermarkExtra },
    with: {
      items: { orderBy: { id: "asc" } },
      messages: {
        columns: { event: true, createdAt: true },
        where: {
          kind: "event",
          RAW: (t) => sql`${t.event}->>'type' = 'disputed'`,
        },
        orderBy: { id: "desc" },
        limit: 1,
      },
      toUser: { with: { cosmoAccounts: partyLinksColumns } },
      toCosmo: { columns: { username: true } },
    },
    orderBy: { createdAt: "desc", id: "desc" },
  });
}

type ListingTradeRow = Awaited<ReturnType<typeof readListingTrades>>[number];

/**
 * The latest trade from the listing that got under way, so a closed listing
 * can link to it: the viewer's own, or anyone's for its poster
 * (`claimerId` undefined).
 */
async function readLatestAcceptedTrade(
  listingId: string,
  claimerId: string | undefined,
) {
  const trade = await db.query.tradeOffers.findFirst({
    where: {
      kind: "trade",
      toUserId: claimerId ?? EmptyFilter,
      acceptedAt: { isNotNull: true },
      items: { listingId },
    },
    columns: { id: true },
    orderBy: { createdAt: "desc", id: "desc" },
  });
  return trade?.id ?? null;
}

/**
 * The claimer's latest trade from the listing, with its items in id order.
 * A claimer holds at most one live trade or pending offer per listing and
 * can't start another beside it, so an open one is always their latest.
 */
function readClaimerTrade(listingId: string, claimerId: string) {
  return db.query.tradeOffers.findFirst({
    where: { kind: "trade", toUserId: claimerId, items: { listingId } },
    columns: { id: true, status: true, deadlineAt: true, expiresAt: true },
    with: { items: { orderBy: { id: "asc" } } },
    orderBy: { createdAt: "desc", id: "desc" },
  });
}

/**
 * How a claimer's latest trade from the listing ended when it was an offer
 * the poster or the listing ended (EndedOfferStatus), else null: one they
 * withdrew needs no word, and any later trade replaces it.
 */
function endedOffer(status: TradeOfferStatus): EndedOfferStatus | null {
  switch (status) {
    case "declined":
    case "expired":
    case "stale":
      return status;
    default:
      return null;
  }
}

// the poster's items and the claimer's on a trade from the listing, in id order
function tradeSides(row: { items: readonly TradeOfferItem[] }) {
  const side = (sender: "from" | "to") =>
    row.items.flatMap((item) =>
      item.sender === sender && item.kind === "objekt"
        ? [storedObjektItemSchema.parse(item)]
        : [],
    );
  return { from: side("from"), to: side("to") };
}

/**
 * How many objekts each side of a trade from the listing sends, and its
 * payment.
 */
function tradeSize(row: { items: readonly TradeOfferItem[] }): TradeRatio {
  const { from, to } = tradeSides(row);
  return {
    give: from.length,
    get: to.length,
    payment: tradePayment(row.items),
  };
}

/**
 * A pending offer's two sides as its claimer sees them on the listing: the
 * pool objekts it picked and the claimer's it gives, with their serials and
 * collections.
 */
async function offerSides(row: { items: readonly TradeOfferItem[] }) {
  const { from, to } = tradeSides(row);
  const items = [...from, ...to];
  const indexed = await readIndexed(
    [...new Set(items.map((item) => item.attributes.slug))],
    items.map((item) => item.tokenId),
  );
  return {
    picks: from.map((item) => feedItem(item, indexed)),
    given: to.map((item) => feedItem(item, indexed)),
  };
}

// a trade's claimer, rated by their feedback over the accounts they link now
function claimer(
  row: ListingTradeRow,
  reps: ReadonlyMap<string, UserFeedbackTotals>,
) {
  return toTradeParty(row.toUserId, row.toUser, row.toCosmo, reps);
}

/**
 * The poster's side of their open listing: its pending offers, each judged
 * as accepting it would be right now (offerRefusal), and every trade it
 * started, a live one with where it stands for the poster. The indexer is
 * read once for the page, for every offer's tokens.
 */
async function readPosterSide(listing: {
  id: string;
  fromAddress: string;
  units: ListingSize;
  options: ListingOption[];
  pool: readonly number[];
  posterRefusal: PosterRefusal | null;
}): Promise<{ offers: ListingOfferSummary[]; trades: ListingTrade[] }> {
  const rows = await readListingTrades(listing.id);
  const reps = await readUserReps(rows.flatMap((row) => row.toUserId ?? []));
  const pending = rows.flatMap((row) => {
    if (row.status !== "pending") return [];
    // trade_offers_trade_chk: every pending offer expires
    if (row.expiresAt === null) {
      throw new Error(`offer ${row.id} has no expiry`);
    }
    // an offer on a listing pins the claimer's address when it's sent
    if (row.toAddress === null) {
      throw new Error(`offer ${row.id} has no claimer address`);
    }
    // every write of a trade from a listing records the option it gives
    if (row.listingOption === null) {
      throw new Error(`offer ${row.id} has no listing option`);
    }
    return [
      {
        row,
        option: row.listingOption,
        expiresAt: row.expiresAt,
        toAddress: row.toAddress,
        sides: tradeSides(row),
      },
    ];
  });
  const offered = pending.flatMap(({ sides }) => [...sides.from, ...sides.to]);
  const tokenIds = [...new Set(offered.map((item) => item.tokenId))];
  const indexed = await readIndexed(
    [...new Set(offered.map((item) => item.attributes.slug))],
    tokenIds,
  );
  const flagsFor = await readSharedTokenFlags(db, tokenIds, [
    listing.fromAddress,
    ...pending.map(({ toAddress }) => toAddress),
  ]);
  const pool = new Set(listing.pool);
  const options = listing.options.map(tradeOption);
  const now = new Date();

  return {
    offers: pending.map(
      ({ row, option, expiresAt, toAddress, sides }): ListingOfferSummary => {
        const picks = sides.from.map((item) => item.tokenId);
        const given = sides.to.map((item) => item.tokenId);
        const payment = tradePayment(row.items);
        return {
          tradeId: row.id,
          claimer: claimer(row, reps),
          option,
          picks: sides.from.map((item) => feedItem(item, indexed)),
          given: sides.to.map((item) => feedItem(item, indexed)),
          payment,
          parts: tradeParts(row.items),
          expiresAt,
          refusal: offerRefusal(
            { expiresAt, option, picks, units: row.units, given, payment },
            { ...listing, pool, options },
            {
              address: toAddress,
              linked:
                row.toUser !== null &&
                claimerLink(row.toUser, row.toUser.cosmoAccounts, toAddress)
                  .kind === "linked",
            },
            {
              states: indexed.states,
              poster: flagsFor(listing.fromAddress),
              claimer: flagsFor(toAddress),
            },
            now,
          ),
        };
      },
    ),
    trades: rows.flatMap((row): ListingTrade[] => {
      if (row.status === "pending") return [];
      // readListingTrades reads only pending offers and accepted trades
      if (row.acceptedAt === null) {
        throw new Error(`trade ${row.id} was never accepted`);
      }
      const { to } = tradeSides(row);
      const trade = {
        tradeId: row.id,
        claimer: claimer(row, reps),
        acceptedAt: row.acceptedAt,
        // a pick and any copy its receiver accepted in its place, which may have come from the pool
        tokenIds: row.items.flatMap((item) =>
          item.sender === "from" && item.kind === "objekt"
            ? [item.tokenId, item.substituteTokenId].flatMap((id) => id ?? [])
            : [],
        ),
        units: row.units,
        givenCount: to.length,
        payment: tradePayment(row.items),
      };
      switch (row.status) {
        case "accepted": {
          // trade_offers_accepted_chk: an accepted trade has a deadline
          if (row.deadlineAt === null) {
            throw new Error(`trade ${row.id} has no deadline`);
          }
          const state = tradeState(row, row.items);
          return [
            {
              ...trade,
              status: row.status,
              deadlineAt: row.deadlineAt,
              nextStep: nextStep(state, "from", {
                deadlinePassed: deadlinePassed(
                  state,
                  row.deadlineAt,
                  row.watermark,
                ),
              }),
            },
          ];
        }
        case "disputed": {
          // trade_offers_accepted_chk: a disputed trade has a deadline
          if (row.deadlineAt === null) {
            throw new Error(`trade ${row.id} has no deadline`);
          }
          return [
            {
              ...trade,
              status: row.status,
              deadlineAt: row.deadlineAt,
              dispute: tradeDispute(tradeState(row, row.items), row.messages),
            },
          ];
        }
        case "completed":
        case "cancelled":
        case "timed_out":
          if (row.endedAt === null) {
            throw new Error(`trade ${row.id} ended without an end`);
          }
          return [{ ...trade, status: row.status, endedAt: row.endedAt }];
        default:
          throw new Error(`trade ${row.id} from a listing is ${row.status}`);
      }
    }),
  };
}

/**
 * The candidate's side of an open listing, for each of its options: the
 * most units they can take giving it, bounded by the free pool or a buy
 * listing's units left, and what they hold (allocateUnits), and per want row how many
 * usable copies of the collections it fits they own before the cap and how
 * many it is short at that size, one unit's when they can't fill one. One
 * holdings read covers every option's rows. The allocation runs here,
 * since one copy can fit two rows, but only its counts leave, so the
 * answer stays as small as the listing whatever the viewer holds. An
 * option of a payment alone has no rows, and its candidate can take as
 * many units as the free pool and the caps allow.
 */
async function readCandidateSide(
  address: string,
  options: readonly ListingOption[],
  room: UnitsRoom,
): Promise<CandidateOption[]> {
  const claimable = options.map((option) => tradeOption(option).wants);
  // no claim takes more than MAX_TOTAL_WANTED copies, of one collection or all
  const inventory = await readCandidates(
    address,
    claimable.flat(),
    MAX_TOTAL_WANTED,
  );
  // one entry per collection: its values and every usable copy, before the cap
  const owned = new Map(
    inventory.map((copy) => [
      copy.collectionId,
      { ...copy.attributes, owned: copy.owned },
    ]),
  );

  return claimable.map((wants) => {
    const { units, allocation } = allocateUnits(
      wants,
      inventory.map((copy) => ({ tokenId: copy.tokenId, ...copy.attributes })),
      room,
    );
    return {
      units,
      rows: wants.map((want, index): CandidateRow => ({
        owned: sum(
          [...owned.values()].filter((collection) =>
            fitsWant(want, collection),
          ),
          (collection) => collection.owned,
        ),
        // allocate() answers every want, in order
        missing: allocation[index]?.missing ?? want.count,
      })),
    };
  });
}

/**
 * The signed-in viewer's side of a listing, shown in place of Accept.
 * Always the session's own view; signed out, it's anonymous. Only the
 * listing's parties learn its trades' ids. The poster of an open listing
 * gets its offers and trades; a viewer with a live trade or a pending offer
 * from it gets that; anyone else is a candidate, judged against the `free`
 * objekts of the pool from the account `address` names, their primary when
 * it names none or one they no longer hold, which the answer's `address`
 * shows. Only an open listing's candidates are read: closed listings and
 * the poster's own never touch the viewer's holdings.
 */
export async function readListingViewer(
  listing: {
    id: string;
    status: TradeOfferStatus;
    fromUserId: string | null;
    fromAddress: string;
    units: ListingSize;
    options: ListingOption[];
    /** the pool's objekts that haven't left it */
    pool: readonly number[];
    /** how many of them are free to claim */
    free: number;
    /** how the poster's account refuses their accepts, when it stops any claim (posterRefusal()) */
    posterRefusal: PosterRefusal | null;
  },
  viewerId: string | undefined,
  address: string | undefined,
): Promise<ListingViewer> {
  if (viewerId === undefined) return { role: "anonymous" };
  const own = listing.fromUserId === viewerId;

  if (listing.status !== "open") {
    return {
      role: "closed",
      tradeId: await readLatestAcceptedTrade(
        listing.id,
        own ? undefined : viewerId,
      ),
    };
  }
  if (own) {
    return {
      role: "poster",
      address: listing.fromAddress,
      ...(await readPosterSide(listing)),
    };
  }

  // a claimer's latest trade from the listing is their live one or pending offer, if any
  const trade = await readClaimerTrade(listing.id, viewerId);
  if (trade?.status === "pending" && trade.expiresAt !== null) {
    return {
      role: "offerer",
      tradeId: trade.id,
      expiresAt: trade.expiresAt,
      ...(await offerSides(trade)),
      payment: tradePayment(trade.items),
    };
  }
  if (
    trade !== undefined &&
    openTradeStatuses.some((status) => status === trade.status)
  ) {
    return {
      role: "claimer",
      tradeId: trade.id,
      deadlineAt: trade.status === "disputed" ? null : trade.deadlineAt,
      size: tradeSize(trade),
    };
  }

  const links = await getCosmoLinks(db, viewerId);
  const [primary] = links;
  if (primary === undefined) return { role: "unlinked" };
  // an account the viewer stopped holding, as from a stale tab, reads as their primary
  const held =
    (address === undefined ? undefined : heldAddress(links, address)) ??
    primary.address;
  // the listing's `stop` says whether the pool or the poster's account stops a claim
  return {
    role: "candidate",
    address: held,
    options: await readCandidateSide(
      held,
      listing.options,
      listing.units.kind === "pool"
        ? { ...listing.units, free: listing.free }
        : listing.units,
    ),
    ownAddress: holdsAddress(links, listing.fromAddress),
    endedOffer: trade === undefined ? null : endedOffer(trade.status),
  };
}
