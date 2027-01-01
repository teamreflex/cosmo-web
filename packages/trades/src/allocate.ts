import type { ObjektVersion } from "@apollo/cosmo/reprints";
import { MAX_PER_ROW, MAX_TOTAL_WANTED } from "./caps";
import type { ListingUnits } from "./lifecycle";
import type { ListingPayment, TradePayment } from "./payment";
import { matchesRanges, type ObjektAttributes, type RangeFilter } from "./range";

/**
 * A collection a want row names and the only version it takes of it, null
 * for either.
 */
type WantedCollection = { slug: string; version: ObjektVersion | null };

/**
 * What a want row can still take on a listing that closes once it has everything it asks for:
 * `count` more objekts, less the ones live trades are bringing, and for a choice row none of the
 * collections in `given`, which completed and live trades gave already.
 */
export type WantLeft = { count: number; given: readonly string[] };

/**
 * One row of a listing's trade side: a number of copies of one collection,
 * a number of distinct objekts each in any of its ranges, or a number of
 * objekts in any mix of a set of collections. Each takes only the `version`
 * it names, or either when that's null, which an "any of" row says for each
 * of its collections. A row with `left` takes only that much more, and a
 * choice row that has it takes each collection once.
 */
export type TradeWant = { count: number; left?: WantLeft } & (
  | ({ kind: "exact" } & WantedCollection)
  | { kind: "range"; ranges: readonly RangeFilter[]; version: ObjektVersion | null }
  | { kind: "choice"; options: readonly WantedCollection[] }
);

/**
 * The want as rows that each take one version: an "any of" row's collections
 * as an exact row each, but the ones it was given already, and any other row
 * as it is.
 */
export function singleVersionWants(want: TradeWant): Exclude<TradeWant, { kind: "choice" }>[] {
  return want.kind === "choice"
    ? want.options
        .filter(({ slug }) => want.left?.given.includes(slug) !== true)
        .map((option) => ({ kind: "exact", count: want.count, ...option }))
    : [want];
}

/**
 * A copy as a want row judges it: its collection's values, and which
 * version it is, null while that isn't known.
 */
export type WantedCopy = ObjektAttributes & { version: ObjektVersion | null };

export type InventoryObjekt = WantedCopy & { tokenId: number };

/**
 * Whether the objekt can fill the want: the same collection for an exact
 * row, inside one of the ranges, or one of the choice row's collections it
 * wasn't given already, in the version the row asks for. A copy whose
 * version isn't known only fits a row that takes either.
 */
export function fitsWant(want: TradeWant, objekt: WantedCopy) {
  const names = ({ slug, version }: WantedCollection) =>
    objekt.slug === slug && takesVersion(version, objekt);

  switch (want.kind) {
    case "exact":
      return names(want);
    case "range":
      return matchesRanges(want.ranges, objekt) && takesVersion(want.version, objekt);
    case "choice":
      return want.options.some(names) && want.left?.given.includes(objekt.slug) !== true;
  }
}

function takesVersion(version: ObjektVersion | null, objekt: WantedCopy) {
  return version === null || objekt.version === version;
}

/**
 * Whether the row takes each collection once, so no two of its objekts share one: a choice row of a
 * listing that closes once it has everything it asks for.
 */
export function takesEachOnce(want: TradeWant) {
  return want.kind === "choice" && want.left !== undefined;
}

/**
 * The rows as the listing's terms ask for them, whatever its trades have given already, which a
 * claim or an offer is fitted to before it is judged against what is left.
 */
export function postedWants(wants: readonly TradeWant[]): TradeWant[] {
  return wants.map((want) =>
    want.left === undefined ? want : { ...want, left: { ...want.left, given: [] } },
  );
}

/**
 * How many more units an option can take: as many as the row with the least left covers, and no
 * bound from rows a listing takes without end.
 */
export function optionUnitsLeft(wants: readonly TradeWant[]) {
  return Math.min(
    ...wants.map(({ count, left }) =>
      left === undefined ? Infinity : Math.floor(left.count / count),
    ),
  );
}

/**
 * How many more units a listing takes giving one of its options (`option`): as many as the option
 * needs, but none once trades bring all of any option, since the listing closes with the first one
 * the poster has all of.
 */
export function listingUnitsLeft(options: readonly (readonly TradeWant[])[], option: number) {
  return options.some((wants) => optionUnitsLeft(wants) === 0)
    ? 0
    : optionUnitsLeft(options[option] ?? []);
}

/**
 * The tokens picked for one want, in inventory order, and how many it is
 * still short.
 */
export type WantAllocation = { tokenIds: number[]; missing: number };

/**
 * Pick tokens from the inventory for every want, each token used once.
 * Exact rows go first, since they can take the fewest collections. Ranges
 * and choice rows follow, fewest candidates first,
 * each taking candidates in inventory order. When that greedy pass leaves a
 * row short, augmenting paths move tokens between rows to free one up, so
 * the result is short only when no assignment could cover every row. A row
 * that takes each collection once (takesEachOnce()) never holds two copies
 * of one.
 */
export function allocate(
  wants: readonly TradeWant[],
  inventory: readonly InventoryObjekt[],
): WantAllocation[] {
  const rows = wants.map((want) => ({
    want,
    // inventory indexes this want could take, in inventory order
    candidates: inventory.flatMap((objekt, index) => (fitsWant(want, objekt) ? [index] : [])),
    picks: new Set<number>(),
  }));
  type Row = (typeof rows)[number];
  const owners = new Map<number, Row>();

  // whether a row that takes each collection once holds the candidate's
  const holdsCopy = (row: Row, candidate: number) =>
    takesEachOnce(row.want) &&
    [...row.picks].some((pick) => inventory[pick]?.slug === inventory[candidate]?.slug);

  const isExact = (row: Row) => row.want.kind === "exact";
  const order = rows.toSorted((a, b) => {
    if (isExact(a) !== isExact(b)) return isExact(a) ? -1 : 1;
    return isExact(a) ? 0 : a.candidates.length - b.candidates.length;
  });

  for (const row of order) {
    for (const candidate of row.candidates) {
      if (row.picks.size === row.want.count) break;
      if (owners.has(candidate) || holdsCopy(row, candidate)) continue;
      owners.set(candidate, row);
      row.picks.add(candidate);
    }
  }

  /**
   * Find another token for `row`: a free candidate, or one held by another
   * row that can take a different token in its place. The candidate moves
   * before its holder looks for that token, so every row in the chain is
   * judged on what it will hold, and moves back when the holder finds none.
   */
  function augment(row: Row, visited: Set<number>): boolean {
    for (const candidate of row.candidates) {
      if (visited.has(candidate) || row.picks.has(candidate) || holdsCopy(row, candidate)) {
        continue;
      }
      visited.add(candidate);

      const holder = owners.get(candidate);
      holder?.picks.delete(candidate);
      owners.set(candidate, row);
      row.picks.add(candidate);
      if (holder === undefined || augment(holder, visited)) return true;

      row.picks.delete(candidate);
      owners.set(candidate, holder);
      holder.picks.add(candidate);
    }
    return false;
  }

  for (const row of order) {
    while (row.picks.size < row.want.count && augment(row, new Set())) {
      // each pass adds one token to this row without shrinking another
    }
  }

  return rows.map(({ want, picks }) => ({
    tokenIds: [...picks]
      .toSorted((a, b) => a - b)
      .flatMap((candidate) => inventory[candidate]?.tokenId ?? []),
    missing: want.count - picks.size,
  }));
}

/**
 * Whether every want got all its tokens.
 */
export function isFullyAllocated(allocation: readonly WantAllocation[]) {
  return allocation.every((row) => row.missing === 0);
}

/**
 * The want rows for a claim of `units` units: every row's count times the
 * units.
 */
export function scaleWants(wants: readonly TradeWant[], units: number) {
  return wants.map((want) => ({ ...want, count: want.count * units }));
}

/**
 * A listing's units (ListingUnits) with what bounds the units it can take
 * now: the free objekts of a pool listing's pool, and the units a buy
 * listing's live and completed trades hold (`taken`).
 */
export type UnitsRoom =
  | (Extract<ListingUnits, { kind: "pool" }> & { free: number })
  | (Extract<ListingUnits, { kind: "buy" }> & { taken: number });

/**
 * How many more units a listing can take right now: as many as its free
 * pool objekts make for a pool listing, and its most units less the ones
 * its trades hold for a buy listing.
 */
export function unitsLeft(room: UnitsRoom) {
  return room.kind === "pool"
    ? Math.floor(room.free / room.unitSize)
    : Math.max(room.maxUnits - room.taken, 0);
}

/**
 * The most units of a listing one claim can take from the inventory, with
 * the allocation at that size. A claim is bounded by what the listing can
 * take now (unitsLeft), by what the option still needs (optionUnitsLeft),
 * by MAX_PER_ROW on each scaled row and MAX_TOTAL_WANTED on the total, and
 * by what the inventory can fill. Fewer units always fill when more do,
 * since a subset of a full allocation is still full, so the sizes are tried
 * from the largest down. When not even one unit fills, units is 0 and the
 * allocation is one unit's, which shows what's short.
 */
export function allocateUnits(
  wants: readonly TradeWant[],
  inventory: readonly InventoryObjekt[],
  room: UnitsRoom,
) {
  const cap = Math.min(
    unitsLeft(room),
    optionUnitsLeft(wants),
    Math.floor(MAX_TOTAL_WANTED / wants.reduce((sum, want) => sum + want.count, 0)),
    ...wants.map((want) => Math.floor(MAX_PER_ROW / want.count)),
  );
  for (let size = cap; size > 1; size--) {
    const allocation = allocate(scaleWants(wants, size), inventory);
    if (isFullyAllocated(allocation)) return { units: size, allocation };
  }
  const allocation = allocate(wants, inventory);
  return {
    units: cap >= 1 && isFullyAllocated(allocation) ? 1 : 0,
    allocation,
  };
}

/**
 * Whether the tokens an offer gives for `units` units of `option` are still all needed: the listing
 * takes that many more (listingUnitsLeft()), and no "any of" row was given one of their collections
 * since.
 */
export function stillNeeded(
  options: readonly (readonly TradeWant[])[],
  option: number,
  units: number,
  tokens: readonly InventoryObjekt[],
) {
  return (
    units <= listingUnitsLeft(options, option) &&
    isFullyAllocated(allocate(scaleWants(options[option] ?? [], units), tokens))
  );
}

/**
 * How many units a pick of `picked` pool objekts takes, or null when it
 * isn't a whole number of units of `unitSize`.
 */
export function unitsOf(picked: number, unitSize: number) {
  return picked > 0 && picked % unitSize === 0 ? picked / unitSize : null;
}

/**
 * Whether the tokens fill the wants exactly: every want gets its count and
 * every token, each one once, goes to a want. A sale asks for no objekts,
 * so only no tokens fill it. Accepting an offer on a listing allocates its
 * tokens afresh, whichever rows they were sent for.
 */
export function fillsExactly(wants: readonly TradeWant[], tokens: readonly InventoryObjekt[]) {
  return (
    new Set(tokens.map((token) => token.tokenId)).size === tokens.length &&
    wants.reduce((sum, want) => sum + want.count, 0) === tokens.length &&
    isFullyAllocated(allocate(wants, tokens))
  );
}

/**
 * An edited option's rows with all of them still to give, `trades` times over, which its listing's
 * live trades are fitted to (creditTokens()). An option the listing takes for as long as its pool
 * lasts (`trades` null) counts nothing, so it has no rows.
 */
export function neededWants(wants: readonly TradeWant[], trades: number | null): TradeWant[] {
  return trades === null
    ? []
    : wants.map((want) => ({ ...want, left: { count: want.count * trades, given: [] } }));
}

/**
 * Which row of a listing's new terms each of its live trades' tokens counts toward, by option and
 * row index, once an edit replaced the rows they were claimed for. A trade counts for the whole
 * units its tokens fill, since a listing closes once one row has all it needs, taking every trade
 * to bring every row: one that no longer brings a full unit counts toward nothing, nor do tokens
 * past the units it fills. It goes to the option its tokens fill most of, its own (`option`) before
 * another that takes as many. A row that takes each collection once isn't filled by one an earlier
 * trade already brings.
 */
export function creditTokens(
  options: readonly (readonly TradeWant[])[],
  trades: readonly {
    option: number | null;
    tokens: readonly InventoryObjekt[];
  }[],
) {
  // the collections credited to each option's rows so far
  const given = options.map((wants) => wants.map((): string[] => []));
  return trades.flatMap((trade) => {
    const fits = options.map((wants, option) => {
      const open = wants.map((want, row) =>
        want.left === undefined
          ? want
          : {
              ...want,
              left: { ...want.left, given: given[option]?.[row] ?? [] },
            },
      );
      // a unit takes one token at least, so the trade fills no more units than it brings tokens
      const { units, allocation } = allocateUnits(open, trade.tokens, {
        kind: "pool",
        unitSize: 1,
        free: trade.tokens.length,
      });
      return units === 0
        ? []
        : allocation.flatMap(({ tokenIds }, row) =>
            tokenIds.map((tokenId) => ({ tokenId, option, row })),
          );
    });
    const own = trade.option === null ? undefined : fits[trade.option];
    const best = fits.reduce(
      (most, tokens) => (tokens.length > most.length ? tokens : most),
      own ?? [],
    );
    for (const { tokenId, option, row } of best) {
      const token = trade.tokens.find((each) => each.tokenId === tokenId);
      if (token !== undefined) given[option]?.[row]?.push(token.slug);
    }
    return best;
  });
}

/**
 * A claimer's token on an offer as the indexer reads it when the offer is
 * accepted: its collection values, or missing when the indexer doesn't know
 * the id.
 */
export type OfferedToken =
  { kind: "missing"; tokenId: number } | ({ kind: "found" } & InventoryObjekt);

/**
 * How many units an offer on a listing takes: its picks in units of a pool
 * listing (unitsOf), or the units it recorded on a buy listing, which it
 * picks nothing from. Null when that doesn't hold, so the terms changed.
 */
export function offerUnits(
  offer: { picks: readonly number[]; units: number | null },
  units: ListingUnits,
) {
  if (units.kind === "pool") return unitsOf(offer.picks.length, units.unitSize);
  return offer.picks.length === 0 ? offer.units : null;
}

/**
 * Why an offer on a listing no longer fits the listing as it is now, or
 * null when it does, which accepting it requires: every pick is still in
 * the pool, the offer takes a whole number of the listing's units
 * (offerUnits), the claimer's tokens fill the current want rows scaled to
 * those units exactly (fillsExactly), and its payment fits the listing's
 * (paymentFits), else the terms changed. A claimer token the indexer
 * doesn't know is the claimer's to answer for, so it is named rather than
 * read as the terms changing. How many units a buy listing has left, and
 * what the option still needs, are judged apart from its terms.
 */
export function listingOfferRefusal(
  offer: {
    picks: readonly number[];
    units: number | null;
    given: readonly OfferedToken[];
    payment: TradePayment | null;
  },
  listing: {
    pool: ReadonlySet<number>;
    units: ListingUnits;
    wants: readonly TradeWant[];
    payment: ListingPayment | null;
  },
): { reason: "terms_changed" } | { reason: "token_missing"; tokenId: number } | null {
  const units = offerUnits(offer, listing.units);
  if (
    units === null ||
    !offer.picks.every((tokenId) => listing.pool.has(tokenId)) ||
    !paymentFits(offer.payment, listing.payment, units)
  ) {
    return { reason: "terms_changed" };
  }
  const missing = offer.given.find((token) => token.kind === "missing");
  if (missing) return { reason: "token_missing", tokenId: missing.tokenId };
  return fillsExactly(
    scaleWants(postedWants(listing.wants), units),
    offer.given.flatMap((token) => (token.kind === "found" ? [token] : [])),
  )
    ? null
    : { reason: "terms_changed" };
}

/**
 * Whether an offer's payment, for every unit it takes, fits the listing's:
 * both have one or neither does, sent by the same side in the same
 * currency, and at a fixed price it is that price for every unit. A
 * listing that takes offers on its payment takes any amount.
 */
export function paymentFits(
  offer: TradePayment | null,
  listing: ListingPayment | null,
  units: number,
) {
  if (offer === null || listing === null) return offer === listing;
  return (
    offer.sender === listing.side &&
    offer.currency === listing.currency &&
    (listing.mode !== "price_only" || offer.amount === listing.amount * units)
  );
}
