import { and, type AnyColumn, eq, exists, inArray, or, sql } from "drizzle-orm";
import { alias, QueryBuilder } from "drizzle-orm/pg-core";
import { tradeListingWants, tradeOfferItems, tradeOffers } from "./schema";
import { liveTradeStatuses, takenTradeStatuses, type TradeStatus } from "./types";

/**
 * What every listing write sets `updated_at` to: the database clock, but
 * always at least a millisecond past the old value, so it strictly increases
 * however the app servers' clocks drift. Accept compares it to the value the
 * claimer saw.
 */
export const bumpUpdatedAt = sql`greatest(clock_timestamp(), ${tradeOffers.updatedAt} + interval '1 millisecond')`;

/**
 * A locked trade's row, guarded on the status it was locked in. The lock
 * means nothing else can have changed it, so an update that matches nothing
 * is a bug.
 */
export function lockedTradeRow(trade: { id: string; state: { status: TradeStatus } }) {
  return and(eq(tradeOffers.id, trade.id), eq(tradeOffers.status, trade.state.status));
}

/**
 * The listings among the ids that are still open.
 */
export function openListings(listingIds: readonly string[]) {
  return and(
    inArray(tradeOffers.id, [...listingIds]),
    eq(tradeOffers.kind, "listing"),
    eq(tradeOffers.status, "open"),
  );
}

/**
 * The rows of each listing's pool holding any of its tokens. No listings
 * match no rows, where an empty `or()` would match every item.
 */
export function poolRows(pools: readonly (readonly [listingId: string, tokenIds: number[]])[]) {
  return (
    or(
      ...pools.map(([listingId, tokenIds]) =>
        and(eq(tradeOfferItems.offerId, listingId), inArray(tradeOfferItems.tokenId, tokenIds)),
      ),
    ) ?? sql`false`
  );
}

const qb = new QueryBuilder();
const poolTrade = alias(tradeOffers, "pool_trade");

// a trade from the listing in `statuses`, found through any of its items, which keep the listing's id
function tradeFromListing(statuses: readonly TradeStatus[]) {
  return and(
    eq(tradeOfferItems.listingId, tradeOffers.id),
    inArray(poolTrade.status, [...statuses]),
  );
}

/**
 * The units of a buy listing's trades in `statuses`, as an int: only a
 * trade claimed from a buy listing records its units. A pool listing
 * (`max_units` null) reads 0 without running the sum. `listing` is the
 * listing's columns, aliased or not.
 */
function listingUnitsIn(
  listing: { id: AnyColumn; maxUnits: AnyColumn },
  statuses: readonly TradeStatus[],
) {
  return sql<number>`(case when ${listing.maxUnits} is null then 0 else (${qb
    .select({ units: sql`coalesce(sum(${poolTrade.units}), 0)` })
    .from(poolTrade)
    .where(
      and(
        inArray(poolTrade.status, [...statuses]),
        exists(
          qb
            .select({ id: tradeOfferItems.id })
            .from(tradeOfferItems)
            .where(
              and(
                eq(tradeOfferItems.offerId, poolTrade.id),
                eq(tradeOfferItems.listingId, listing.id),
              ),
            ),
        ),
      ),
    )}) end)::int`.mapWith(Number);
}

/**
 * The units a buy listing's live and completed trades hold, which its most
 * units bound; a pending offer holds none, and a pool listing reads 0
 * (listingUnitsIn).
 */
export function listingTakenUnits(listing: { id: AnyColumn; maxUnits: AnyColumn }) {
  return listingUnitsIn(listing, takenTradeStatuses);
}

/**
 * How many of a listing's trades are in `statuses`, as an int, found
 * through the items that keep the listing's id: `pending` counts the offers
 * waiting on its poster, `liveTradeStatuses` the trades under way.
 */
export function listingTradeCount(listing: { id: AnyColumn }, statuses: readonly TradeStatus[]) {
  return sql<number>`(${qb
    .select({ count: sql`count(distinct ${poolTrade.id})` })
    .from(tradeOfferItems)
    .innerJoin(poolTrade, eq(poolTrade.id, tradeOfferItems.offerId))
    .where(
      and(eq(tradeOfferItems.listingId, listing.id), inArray(poolTrade.status, [...statuses])),
    )})::int`.mapWith(Number);
}

const wantItem = alias(tradeOfferItems, "want_item");
const wantTrade = alias(tradeOffers, "want_trade");

// the objekts given for a want row in trades in `statuses`, which keep the row's id (`want_id`)
function givenFor(wantId: AnyColumn, statuses: readonly TradeStatus[]) {
  return and(eq(wantItem.wantId, wantId), inArray(wantTrade.status, [...statuses]));
}

/**
 * How many objekts a want row was given in its listing's trades in
 * `statuses`, as an int: `completed` counts what the poster received, and
 * the live statuses beside it what is on its way. A row without `needed`
 * reads 0 without the count, since no trade's item names it.
 */
export function wantGiven(
  want: { id: AnyColumn; needed: AnyColumn },
  statuses: readonly TradeStatus[],
) {
  return sql<number>`(case when ${want.needed} is null then 0 else (${qb
    .select({ count: sql`count(*)` })
    .from(wantItem)
    .innerJoin(wantTrade, eq(wantTrade.id, wantItem.offerId))
    .where(givenFor(want.id, statuses))}) end)::int`.mapWith(Number);
}

/**
 * Whether a choice row's collection was given for it in one of its
 * listing's trades in `statuses`, which a row with `needed` takes once.
 */
export function choiceGiven(
  choice: { wantId: AnyColumn; slug: AnyColumn },
  statuses: readonly TradeStatus[],
) {
  return exists(
    qb
      .select({ id: wantItem.id })
      .from(wantItem)
      .innerJoin(wantTrade, eq(wantTrade.id, wantItem.offerId))
      .where(and(givenFor(choice.wantId, statuses), eq(wantItem.slug, choice.slug))),
  );
}

/**
 * Whether the poster has what a want row asks for: it needs less than one
 * more trade gives. Never true of a row without `needed`, a payment's
 * included.
 */
function wantMet(want: { id: AnyColumn; count: AnyColumn; needed: AnyColumn }) {
  return sql<boolean>`(${want.needed} is not null and ${want.needed} - ${wantGiven(want, ["completed"])} < ${want.count})`;
}

const met = alias(tradeListingWants, "met");

/**
 * What closing a listing judges (listingClosing in @apollo/trades), as
 * columns of a select from `trade_offers`: how many objekts are still in
 * its pool, whether one of its trades is live, whether one completed, the
 * units its completed trades filled, and whether the poster has all of one
 * of its options, which one of the option's rows being met (wantMet())
 * decides, since each trade brings every row. Every trade from a listing
 * keeps the listing's id on an item: the poster's objekts, or the poster's
 * payment on a buy listing, whose items are never live, so a trade's status
 * says whether it is live.
 */
export const listingPoolState = {
  pool: sql<number>`(select count(*) from ${tradeOfferItems} where ${tradeOfferItems.offerId} = ${tradeOffers.id} and ${tradeOfferItems.leftAt} is null)::int`.mapWith(
    Number,
  ),
  live: exists(
    qb
      .select({ id: tradeOfferItems.id })
      .from(tradeOfferItems)
      .innerJoin(poolTrade, eq(poolTrade.id, tradeOfferItems.offerId))
      .where(tradeFromListing(liveTradeStatuses)),
  ).mapWith(Boolean),
  completed: exists(
    qb
      .select({ id: tradeOfferItems.id })
      .from(tradeOfferItems)
      .innerJoin(poolTrade, eq(poolTrade.id, tradeOfferItems.offerId))
      .where(tradeFromListing(["completed"])),
  ).mapWith(Boolean),
  completedUnits: listingUnitsIn(tradeOffers, ["completed"]),
  satisfied: exists(
    qb
      .select({ id: met.id })
      .from(met)
      .where(and(eq(met.listingId, tradeOffers.id), wantMet(met))),
  ).mapWith(Boolean),
};

/**
 * What closing a listing reads of it, as closingListings() in
 * @apollo/trades takes it, with its poster to notify.
 */
export const listingClosingColumns = {
  id: tradeOffers.id,
  fromUserId: tradeOffers.fromUserId,
  unitSize: tradeOffers.unitSize,
  maxUnits: tradeOffers.maxUnits,
  ...listingPoolState,
};
