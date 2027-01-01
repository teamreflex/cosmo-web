import { type ObjektVersion, REPRINT_ARTISTS, REPRINT_SEASONS } from "@apollo/cosmo/reprints";
import { collections, objekts } from "@apollo/database/indexer/schema";
import {
  lockedObjekts,
  tradeListingWantOptions,
  tradeListingWantRanges,
  tradeListingWants,
  tradeOfferItems,
  tradeOffers,
} from "@apollo/database/web/schema";
import { choiceGiven, wantGiven } from "@apollo/database/web/sql";
import type {
  ListingOfferMode,
  PaymentMethod,
  TradeListingWant,
  TradeListingWantOption,
  TradeListingWantRange,
  TradeOfferItem,
  TradeSide,
} from "@apollo/database/web/types";
import { liveTradeStatuses, takenTradeStatuses } from "@apollo/database/web/types";
import type { TokenFlags } from "@apollo/trades/holdings";
import type { TradeParts } from "@apollo/trades/lifecycle";
import { parsePaymentItem, type PaymentItem } from "@apollo/trades/payment";
import {
  and,
  type AnyColumn,
  arrayOverlaps,
  countDistinct,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  ne,
  not,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias, QueryBuilder } from "drizzle-orm/pg-core";
import { Objekt } from "../../universal/objekt-conversion";
import { feedColumns, type ListingFeedInput } from "../../universal/schema/listing-feed";
import {
  type ChoiceGiven,
  type ListingFeedItem,
  type ListingFeedWant,
  type ListingOption,
  listingOptions,
  storedObjektItemSchema,
} from "../../universal/trade-listings";
import type { MyTradeSide } from "../../universal/trades";
import { db } from "../db";
import { indexer } from "../db/indexer";
import { objektVersion, readVersions } from "../objekts/reprints.server";
import { type TokenState, toTokenStates } from "./holdings.server";

const qb = new QueryBuilder();

/**
 * Written as a literal matching the feed indexes' WHERE, so a generic plan
 * can still prove the partial indexes apply.
 */
export const openListing = sql`${tradeOffers.kind} = 'listing' AND ${tradeOffers.status} = 'open'`;

const offeredColumns = {
  season: { listing: tradeOffers.seasons, item: tradeOfferItems.season },
  member: { listing: tradeOffers.members, item: tradeOfferItems.members },
  class: { listing: tradeOffers.classes, item: tradeOfferItems.class },
  on_offline: {
    listing: tradeOffers.onOfflines,
    item: tradeOfferItems.onOffline,
  },
  artist: { listing: tradeOffers.artists, item: tradeOfferItems.artist },
  collectionNo: {
    listing: tradeOffers.collectionNos,
    item: tradeOfferItems.collectionNo,
  },
};

const wantColumns = {
  season: {
    exact: tradeListingWants.season,
    range: tradeListingWantRanges.seasons,
    option: tradeListingWantOptions.season,
  },
  member: {
    exact: tradeListingWants.members,
    range: tradeListingWantRanges.members,
    option: tradeListingWantOptions.members,
  },
  class: {
    exact: tradeListingWants.class,
    range: tradeListingWantRanges.classes,
    option: tradeListingWantOptions.class,
  },
  on_offline: {
    exact: tradeListingWants.onOffline,
    range: tradeListingWantRanges.onOfflines,
    option: tradeListingWantOptions.onOffline,
  },
  artist: {
    exact: tradeListingWants.artist,
    range: tradeListingWantRanges.artists,
    option: tradeListingWantOptions.artist,
  },
  collectionNo: {
    exact: tradeListingWants.collectionNo,
    range: tradeListingWantRanges.collectionNos,
    option: tradeListingWantOptions.collectionNo,
  },
};

type FeedSide = ListingFeedInput["filters"]["offering"];

// each artist's members, as fetchRosters() reads them
type Rosters = Readonly<Record<string, readonly string[]>>;

// the narrowed columns of one side; an empty column doesn't narrow
function narrowed(side: FeedSide) {
  return feedColumns.flatMap((column) => {
    const values = side[column] ?? [];
    return values.length ? [{ column, values }] : [];
  });
}

// whether decide-reprints judges the item's collection, as isJudged does for the indexer's rows
const isJudgedItem = and(
  inArray(tradeOfferItems.season, REPRINT_SEASONS),
  inArray(tradeOfferItems.artist, REPRINT_ARTISTS),
  eq(tradeOfferItems.onOffline, "online"),
);

/**
 * Filter offered objekts to one version. Only the indexer knows a copy's version, so it asks about
 * every copy open listings offer that decide-reprints judges. An objekt nobody judges is an
 * original, and one that hasn't been judged yet is neither.
 */
export async function withOfferedVersion(version: ObjektVersion | undefined) {
  if (version === undefined) return [];

  const offered = await db
    .selectDistinct({ tokenId: tradeOfferItems.tokenId })
    .from(tradeOfferItems)
    .innerJoin(tradeOffers, eq(tradeOffers.id, tradeOfferItems.offerId))
    .where(and(openListing, isNull(tradeOfferItems.leftAt), isJudgedItem));
  const tokenIds = await readVersions(
    offered.flatMap(({ tokenId }) => tokenId ?? []),
    version,
  );

  const isKnown = sql`${tradeOfferItems.tokenId} in (select unnest(${sql.param(tokenIds)}::int[]))`;
  return [version === "reprint" ? isKnown : sql`(${isKnown} or not (${isJudgedItem}))`];
}

/**
 * Offering: some single offered objekt holds every narrowed value, the
 * navbar's artists and the version (withOfferedVersion()) included. The
 * listing-level arrays narrow the candidates through their GIN index first;
 * they hold the union over the listing's objekts, so the EXISTS still decides.
 * A buy listing offers no objekt, so it never matches the Offering filters;
 * with only the navbar's artists narrowing, it matches when one of its want
 * rows names one of them (lookingForConditions()).
 */
function offeringConditions(side: FeedSide, artists: string[], rosters: Rosters, onVersion: SQL[]) {
  const columns = narrowed(side);
  const isNarrowed = columns.length > 0 || onVersion.length > 0;
  if (!isNarrowed && artists.length === 0) return [];
  const offering = offeredConditions(columns, artists, onVersion);
  if (isNarrowed) return offering;
  return [or(and(...offering), and(buy, ...lookingForConditions({ artist: artists }, rosters)))];
}

// some single offered objekt holds every narrowed value, the version and one of the navbar's artists
function offeredConditions(
  columns: ReturnType<typeof narrowed>,
  artists: string[],
  onVersion: SQL[],
) {
  const item = and(
    eq(tradeOfferItems.offerId, tradeOffers.id),
    isNull(tradeOfferItems.leftAt),
    // members match when any member the item's collection names is one of the values
    ...columns.map(({ column, values }) =>
      column === "member"
        ? arrayOverlaps(offeredColumns.member.item, values)
        : inArray(offeredColumns[column].item, values),
    ),
    ...(artists.length ? [inArray(tradeOfferItems.artist, artists)] : []),
    ...onVersion,
  );

  return [
    ...columns.map(({ column, values }) => arrayOverlaps(offeredColumns[column].listing, values)),
    ...(artists.length ? [arrayOverlaps(tradeOffers.artists, artists)] : []),
    exists(qb.select({ id: tradeOfferItems.id }).from(tradeOfferItems).where(item)),
  ];
}

/**
 * The artists a range must belong to when the side narrows artists or
 * members: the narrowed artists, and those whose rosters hold a narrowed
 * member, both when both narrow.
 */
function rangeArtistScope(side: FeedSide, rosters: Rosters) {
  const members = side.member ?? [];
  const ofMembers = members.length
    ? Object.keys(rosters).filter((artist) =>
        rosters[artist]?.some((member) => members.includes(member)),
      )
    : undefined;
  if (!side.artist?.length) return ofMembers;
  return ofMembers ? side.artist.filter((artist) => ofMembers.includes(artist)) : side.artist;
}

/**
 * A range belongs to one of `artists` when it names one of them, or names
 * no artist but one of their members, or neither, which is any artist.
 * Its members stand in for its artist since each belongs to one, so a
 * range of HeeJin never reads as idntt's.
 */
function rangeOfArtists(artists: string[], rosters: Rosters) {
  if (artists.length === 0) return sql`false`;
  const members = artists.flatMap((artist) => rosters[artist] ?? []);
  return or(
    arrayOverlaps(tradeListingWantRanges.artists, artists),
    and(
      sql`${tradeListingWantRanges.artists} = '{}'`,
      or(
        sql`${tradeListingWantRanges.members} = '{}'`,
        ...(members.length ? [arrayOverlaps(tradeListingWantRanges.members, members)] : []),
      ),
    ),
  );
}

/**
 * Looking for: some single want row holds every narrowed value. Exact rows
 * match on their copied values; a range row matches when one of its ranges
 * holds them all, where a column holds a value when it's empty (any value)
 * or shares one, and the range belongs to the narrowed artists and the
 * narrowed members' artists (rangeOfArtists()); a choice row matches when
 * one of its collections the poster hasn't received holds them all. So the
 * season of one range or collection and the member of another don't add up.
 * A version matches only a row, or a choice row's collection, that asks for
 * that version alone, not one that takes either. The payment row never
 * matches.
 */
function lookingForConditions(side: FeedSide, rosters: Rosters) {
  const { version } = side;
  const columns = narrowed(side);
  if (columns.length === 0 && version === undefined) return [];
  const scope = rangeArtistScope(side, rosters);

  const exact = and(
    eq(tradeListingWants.kind, "exact"),
    version && eq(tradeListingWants.version, version),
    ...columns.map(({ column, values }) =>
      column === "member"
        ? arrayOverlaps(wantColumns.member.exact, values)
        : inArray(wantColumns[column].exact, values),
    ),
  );
  const range = and(
    eq(tradeListingWants.kind, "range"),
    version && eq(tradeListingWants.version, version),
    exists(
      qb
        .select({ position: tradeListingWantRanges.position })
        .from(tradeListingWantRanges)
        .where(
          and(
            eq(tradeListingWantRanges.wantId, tradeListingWants.id),
            ...columns.flatMap(({ column, values }) => {
              if (column === "artist") return [];
              const stored = wantColumns[column].range;
              return [or(sql`${stored} = '{}'`, arrayOverlaps(stored, values))];
            }),
            ...(scope === undefined ? [] : [rangeOfArtists(scope, rosters)]),
          ),
        ),
    ),
  );
  const choice = and(
    eq(tradeListingWants.kind, "choice"),
    exists(
      qb
        .select({ slug: tradeListingWantOptions.slug })
        .from(tradeListingWantOptions)
        .where(
          and(
            eq(tradeListingWantOptions.wantId, tradeListingWants.id),
            not(choiceGiven(tradeListingWantOptions, ["completed"])),
            version && eq(tradeListingWantOptions.version, version),
            ...columns.map(({ column, values }) =>
              column === "member"
                ? arrayOverlaps(wantColumns.member.option, values)
                : inArray(wantColumns[column].option, values),
            ),
          ),
        ),
    ),
  );

  return [
    exists(
      qb
        .select({ id: tradeListingWants.id })
        .from(tradeListingWants)
        .where(and(eq(tradeListingWants.listingId, tradeOffers.id), or(exact, range, choice))),
    ),
  ];
}

const paymentWant = alias(tradeListingWants, "payment_want");

// an objekt row of the listing, in the option `option` when given
function objektWant(option?: AnyColumn) {
  return qb
    .select({ id: tradeListingWants.id })
    .from(tradeListingWants)
    .where(
      and(
        eq(tradeListingWants.listingId, tradeOffers.id),
        ne(tradeListingWants.kind, "payment"),
        ...(option === undefined ? [] : [eq(tradeListingWants.option, option)]),
      ),
    );
}

// a sale: the claimer sends its payment and some option asks for nothing else
const sale = and(
  eq(tradeOffers.paymentSide, "to"),
  exists(
    qb
      .select({ id: paymentWant.id })
      .from(paymentWant)
      .where(
        and(
          eq(paymentWant.listingId, tradeOffers.id),
          eq(paymentWant.kind, "payment"),
          notExists(objektWant(paymentWant.option)),
        ),
      ),
  ),
);

// a buy: the poster sends its payment for up to its most units and offers no objekts
const buy = isNotNull(tradeOffers.maxUnits);

/**
 * Each listing type as SQL, as listingTypesOf() decides it, so a listing
 * matches every type one of its options makes it: a sale when an option
 * asks for nothing but the claimer's payment, a buy when the poster sends
 * nothing but theirs, and a trade when an option asks for objekts, a
 * payment beside them or not.
 */
function typeConditions(type: ListingFeedInput["type"]) {
  switch (type) {
    case null:
      return [];
    case "trade":
      return [or(isNull(tradeOffers.paymentSide), not(buy)), exists(objektWant())];
    case "sell":
      return [sale];
    case "buy":
      return [buy];
  }
}

const liveCopy = alias(tradeOfferItems, "live_copy");

// a live copy of the token in any trade, probing trade_offer_items_live_token_idx, whose WHERE the bare `live` matches
function liveCopyOf(tokenId: AnyColumn) {
  return qb
    .select({ id: liveCopy.id })
    .from(liveCopy)
    .where(and(eq(liveCopy.tokenId, tokenId), sql`${liveCopy.live}`));
}

// the address's lock on the token, probing address_token_idx
function lockOf(address: AnyColumn, tokenId: AnyColumn) {
  return qb
    .select({ id: lockedObjekts.id })
    .from(lockedObjekts)
    .where(
      and(
        eq(lockedObjekts.address, address),
        eq(lockedObjekts.tokenId, tokenId),
        eq(lockedObjekts.locked, true),
      ),
    );
}

const itemListing = alias(tradeOffers, "item_listing");

/**
 * Relational extras on a listing's items saying what holds each back
 * beside the indexer: a live copy of its token in any trade (`inTrade`),
 * and a lock on it by the listing's address (`locked`). Only a pool item
 * (`left_at` null) is judged; one that left reads false.
 */
export const poolItemExtras = {
  inTrade: (t: { tokenId: AnyColumn; leftAt: AnyColumn }) =>
    sql<boolean>`(${t.leftAt} is null and ${exists(liveCopyOf(t.tokenId))})`.mapWith(Boolean),
  locked: (t: { tokenId: AnyColumn; offerId: AnyColumn; leftAt: AnyColumn }) =>
    sql<boolean>`(${t.leftAt} is null and ${exists(
      qb
        .select({ id: itemListing.id })
        .from(itemListing)
        .where(
          and(eq(itemListing.id, t.offerId), exists(lockOf(itemListing.fromAddress, t.tokenId))),
        ),
    )})`.mapWith(Boolean),
};

/**
 * The flags of a listing's items read with poolItemExtras.
 */
export function poolFlags(
  items: readonly {
    tokenId: number | null;
    inTrade: boolean;
    locked: boolean;
  }[],
): TokenFlags {
  const flagged = (flag: "inTrade" | "locked") =>
    new Set(items.flatMap((item) => (item[flag] && item.tokenId !== null ? [item.tokenId] : [])));
  return { locked: flagged("locked"), live: flagged("inTrade") };
}

/**
 * How many objekts the listing has ever offered, the pool and the ones
 * that left it, each once, as an int (hasRatio()). `listingId` is the
 * listing's id column, aliased or not.
 */
export function postedCount(listingId: AnyColumn) {
  return sql<number>`(${qb
    .select({ posted: countDistinct(tradeOfferItems.tokenId) })
    .from(tradeOfferItems)
    .where(eq(tradeOfferItems.offerId, listingId))})::int`.mapWith(Number);
}

/**
 * Which open listings the feed shows, narrowed by the filters, however much
 * of their pool live trades hold. Values within a column are ORed and
 * columns ANDed, each side on one objekt or want row, so Looking for
 * matches a listing when any of its options does. `type` narrows on the
 * types its options make it (typeConditions()). `rosters` scopes range
 * wants to their members' artists (fetchRosters()), and `onVersion` holds
 * the Offering side's version filter (withOfferedVersion()). Arrays bind
 * through `arrayOverlaps`, `inArray` and typed `unnest` parameters only.
 */
export function listingFeedWhere(
  input: Pick<ListingFeedInput, "filters" | "artists" | "type">,
  rosters: Rosters,
  onVersion: SQL[],
) {
  return and(
    openListing,
    ...typeConditions(input.type),
    ...offeringConditions(input.filters.offering, input.artists, rosters, onVersion),
    ...lookingForConditions(input.filters.lookingFor, rosters),
  );
}

/**
 * The indexer's collections for every slug the page names, and the state
 * of each of its tokens: the serial to show, and the owner and
 * transferability that decide whether it can still be given. One
 * statement joins the tokens onto their collections, so `slugs` must name
 * every token's collection; a token outside them reads as missing.
 */
export async function readIndexed(slugs: string[], tokenIds: number[]) {
  const rows = slugs.length
    ? await indexer
        .select({
          collection: collections,
          objekt: {
            id: objekts.id,
            owner: objekts.owner,
            serial: objekts.serial,
            transferable: objekts.transferable,
          },
          version: objektVersion,
        })
        .from(collections)
        .leftJoin(
          objekts,
          and(eq(objekts.collectionId, collections.id), inArray(objekts.id, tokenIds.map(String))),
        )
        .where(inArray(collections.slug, slugs))
    : [];
  return {
    collections: new Map(
      rows.map(({ collection }) => [collection.slug, Objekt.fromIndexer(collection)]),
    ),
    states: toTokenStates(
      tokenIds,
      rows.flatMap(({ collection, objekt, version }) =>
        objekt === null
          ? []
          : [
              {
                ...objekt,
                version,
                attributes: {
                  slug: collection.slug,
                  artist: collection.artist,
                  member: collection.member,
                  members: collection.members,
                  collectionNo: collection.collectionNo,
                  season: collection.season,
                  class: collection.class,
                  onOffline: collection.onOffline,
                },
              },
            ],
      ),
    ),
  };
}

/**
 * An offered objekt with the serial and collection the indexer knows for
 * it, or null for either it doesn't.
 */
export function feedItem(
  item: Pick<ListingFeedItem, "tokenId" | "attributes">,
  indexed: Awaited<ReturnType<typeof readIndexed>>,
): ListingFeedItem {
  const state = indexed.states.get(item.tokenId);
  return {
    ...item,
    serial: state?.kind === "found" ? state.serial : null,
    isReprint: state?.kind === "found" && state.version === "reprint",
    collection: indexed.collections.get(item.attributes.slug) ?? null,
  };
}

/**
 * A page's item rows folded back into one entry per trade, in row order,
 * each with its objekt items parsed and its payment. Keeps `pageSize`
 * trades; `hasMore` says the rows held a lookahead trade past them.
 */
export function foldTradeItems<Row extends { trade: { id: string }; item: TradeOfferItem }>(
  rows: Row[],
  pageSize: number,
) {
  const grouped = new Map<string, { row: Row; items: TradeOfferItem[] }>();
  for (const row of rows) {
    const trade = grouped.get(row.trade.id);
    if (trade === undefined) {
      grouped.set(row.trade.id, { row, items: [row.item] });
    } else {
      trade.items.push(row.item);
    }
  }

  return {
    hasMore: grouped.size > pageSize,
    trades: [...grouped.values()].slice(0, pageSize).map(({ row, items }) => {
      const payment = items.find((item) => item.kind === "payment");
      return {
        row,
        items,
        objekts: items.flatMap((item) =>
          item.kind === "objekt" ? [{ item, ...storedObjektItemSchema.parse(item) }] : [],
        ),
        payment: payment && parsePaymentItem(payment),
      };
    }),
  };
}

/**
 * One side of a trade as its lists show it: the objekts it sends as feed
 * items, how many have arrived, and its part with its payment. tradeParts()
 * gives a side a part that pays only when it sends the payment item.
 */
export function tradeSideSummary(
  sender: TradeSide,
  objekts: (Pick<ListingFeedItem, "tokenId" | "attributes"> & {
    item: Pick<TradeOfferItem, "sender" | "transferredAt">;
  })[],
  parts: TradeParts,
  payment: PaymentItem | undefined,
  indexed: Awaited<ReturnType<typeof readIndexed>>,
): MyTradeSide {
  const sends = objekts.filter(({ item }) => item.sender === sender);
  const shown = {
    items: sends.map((objekt) => feedItem(objekt, indexed)),
    sent: sends.filter(({ item }) => item.transferredAt !== null).length,
  };
  const part = parts[sender];
  if (part === "send") return { ...shown, part, payment: null };
  if (payment?.sender !== sender) {
    throw new Error("a paying side without a payment");
  }
  return { ...shown, part, payment };
}

/**
 * The columns of a listing's items storedObjektItemSchema parses, for a
 * relational query.
 */
export const storedItemColumns = {
  tokenId: true,
  slug: true,
  artist: true,
  member: true,
  members: true,
  collectionNo: true,
  season: true,
  class: true,
  onOffline: true,
} as const;

/**
 * A listing's want rows as listingOptions() reads them, for a relational
 * query: in posted (id) order, with what the listing's trades have given
 * each, each choice row with its collections and how each was given, and
 * each range row with its ranges.
 */
export const storedWants = {
  orderBy: { id: "asc" },
  extras: {
    received: (t: { id: AnyColumn; needed: AnyColumn }) => wantGiven(t, ["completed"]),
    taken: (t: { id: AnyColumn; needed: AnyColumn }) => wantGiven(t, takenTradeStatuses),
  },
  with: {
    options: {
      orderBy: { slug: "asc" },
      extras: {
        given: (t: { wantId: AnyColumn; slug: AnyColumn }) =>
          sql<ChoiceGiven>`case when ${choiceGiven(t, ["completed"])} then 'received' when ${choiceGiven(t, liveTradeStatuses)} then 'in_trade' end`,
      },
    },
    ranges: { orderBy: { position: "asc" } },
  },
} as const;

/**
 * A listing's stored items and wants, as the relational query reads them.
 */
type StoredParts = {
  id: string;
  paymentSide: TradeSide | null;
  paymentMethods: PaymentMethod[];
  offers: ListingOfferMode | null;
  items: Pick<TradeOfferItem, keyof typeof storedItemColumns>[];
  wants: (TradeListingWant & {
    received: number;
    taken: number;
    options: (TradeListingWantOption & { given: ChoiceGiven })[];
    ranges: TradeListingWantRange[];
  })[];
};

/**
 * Parses each listing's stored items and wants and fills in what the
 * indexer knows: every objekt's serial and the collection behind each
 * offered objekt, exact want and choice row's option. Wants come out
 * grouped into the listing's options (listingOptions()), each keeping its
 * posted (id) order and its payment. The token states come back too, for
 * judging the poster's side.
 */
export async function hydrateListings<T extends StoredParts>(
  rows: T[],
): Promise<{
  listings: (Omit<T, "items" | "wants" | "paymentSide" | "paymentMethods" | "offers"> & {
    items: ListingFeedItem[];
    options: ListingOption<ListingFeedWant>[];
  })[];
  states: ReadonlyMap<number, TokenState>;
}> {
  const listings = rows.map(({ items, wants, paymentSide, paymentMethods, offers, ...rest }) => ({
    rest,
    items: items.map((item) => storedObjektItemSchema.parse(item)),
    options: listingOptions({ id: rest.id, paymentSide, paymentMethods, offers }, wants),
  }));
  const indexed = await readIndexed(
    [
      ...new Set(
        listings.flatMap((listing) => [
          ...listing.items.map((item) => item.attributes.slug),
          ...listing.options.flatMap((option) =>
            option.wants.flatMap((want) => {
              switch (want.kind) {
                case "exact":
                  return [want.objekt.slug];
                case "choice":
                  return want.options.map((choice) => choice.slug);
                case "range":
                  return [];
              }
            }),
          ),
        ]),
      ),
    ],
    [...new Set(listings.flatMap((listing) => listing.items.map((item) => item.tokenId)))],
  );

  return {
    states: indexed.states,
    listings: listings.map((listing) => ({
      ...listing.rest,
      items: listing.items.map((item) => feedItem(item, indexed)),
      options: listing.options.map((option) => ({
        payment: option.payment,
        wants: option.wants.map((want): ListingFeedWant => {
          switch (want.kind) {
            case "exact":
              return {
                ...want,
                collection: indexed.collections.get(want.objekt.slug) ?? null,
              };
            case "choice":
              return {
                ...want,
                options: want.options.map((choice) => ({
                  ...choice,
                  collection: indexed.collections.get(choice.slug) ?? null,
                })),
              };
            case "range":
              return want;
          }
        }),
      })),
    })),
  };
}
