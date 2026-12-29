import { hasReprint, type ObjektVersion } from "@apollo/cosmo/reprints";
import { collections, objekts } from "@apollo/database/indexer/schema";
import { lockedObjekts, tradeOfferItems } from "@apollo/database/web/schema";
import { singleVersionWants, type TradeWant, type WantedCopy } from "@apollo/trades/allocate";
import type { TokenFlags } from "@apollo/trades/holdings";
import type { ListingOptionTerms } from "@apollo/trades/listing";
import type { ObjektAttributes, RangeFilter } from "@apollo/trades/range";
import { addr, isEqual } from "@apollo/util";
import {
  and,
  type AnyColumn,
  arrayOverlaps,
  eq,
  inArray,
  isNull,
  lte,
  ne,
  notInArray,
  or,
  sql,
} from "drizzle-orm";
import { ExpectedError } from "../../universal/errors/expected";
import type { TradeErrorCode } from "../../universal/errors/trades";
import {
  type RangeCounts,
  rangeCounts,
  type RangeMatchCounts,
} from "../../universal/trade-listings";
import { db, type DbOrTx } from "../db";
import { indexer } from "../db/indexer";
import { withRange, withReprintVersion, withWantMatch } from "../objekts/filters.server";
import { objektVersion, withVersion } from "../objekts/reprints.server";

/**
 * A token as the indexer has it, whoever owns it, or missing when the
 * indexer doesn't know the id.
 */
export type TokenState =
  | { kind: "missing"; tokenId: number }
  | {
      kind: "found";
      tokenId: number;
      attributes: ObjektAttributes;
      serial: number;
      /** null until decide-reprints has judged a new mint */
      version: ObjektVersion | null;
      owner: string;
      transferable: boolean;
    };

/**
 * A token as a want row judges it (fitsWant()).
 */
export function wantedCopy(state: Extract<TokenState, { kind: "found" }>): WantedCopy {
  return { ...state.attributes, version: state.version };
}

export type TokenHoldings = TokenFlags & {
  states: ReadonlyMap<number, TokenState>;
};

// the collection values a want row is checked against, as the indexer stores them
const indexedAttributeColumns = {
  slug: collections.slug,
  artist: collections.artist,
  member: collections.member,
  members: collections.members,
  collectionNo: collections.collectionNo,
  season: collections.season,
  class: collections.class,
  onOffline: collections.onOffline,
} satisfies Record<keyof ObjektAttributes, AnyColumn>;

/**
 * Each token's state from the indexer rows read for it, by token id, with
 * every id no row names missing.
 */
export function toTokenStates(
  tokenIds: readonly number[],
  rows: readonly {
    id: string;
    owner: string;
    serial: number;
    version: ObjektVersion | null;
    transferable: boolean;
    attributes: ObjektAttributes;
  }[],
): ReadonlyMap<number, TokenState> {
  const found = new Map(rows.map((row) => [Number(row.id), row]));
  return new Map(
    tokenIds.map((tokenId): [number, TokenState] => {
      const row = found.get(tokenId);
      if (!row) return [tokenId, { kind: "missing", tokenId }];
      const { id: _, ...state } = row;
      return [tokenId, { kind: "found", tokenId, ...state }];
    }),
  );
}

/**
 * Reads every token's indexer state, whoever owns it.
 */
export async function readIndexerTokens(
  tokenIds: readonly number[],
): Promise<ReadonlyMap<number, TokenState>> {
  const rows = await indexer
    .select({
      id: objekts.id,
      owner: objekts.owner,
      serial: objekts.serial,
      version: objektVersion,
      transferable: objekts.transferable,
      attributes: indexedAttributeColumns,
    })
    .from(objekts)
    .innerJoin(collections, eq(objekts.collectionId, collections.id))
    .where(inArray(objekts.id, tokenIds.map(String)));
  return toTokenStates(tokenIds, rows);
}

/**
 * Reads every token's indexer state, plus the address's locks and the live
 * trade items among them, without locking anything. Live items of trades
 * from `editedListing` don't count, as liveItem() says.
 */
export async function readTokenStates(
  address: string,
  tokenIds: readonly number[],
  editedListing?: string,
): Promise<TokenHoldings> {
  const [states, flags] = await Promise.all([
    readIndexerTokens(tokenIds),
    readWebTokenFlags(db, address, tokenIds, editedListing),
  ]);
  return { states, ...flags };
}

/**
 * The live trade items that hold a token back from being offered. An edit
 * passes its listing as `editedListing`, so an objekt live in one of the
 * listing's own trades can stay in its pool, where it's free again if that
 * trade is cancelled.
 */
export function liveItem(editedListing?: string) {
  return and(
    eq(tradeOfferItems.live, true),
    editedListing === undefined
      ? undefined
      : or(isNull(tradeOfferItems.listingId), ne(tradeOfferItems.listingId, editedListing)),
  );
}

/**
 * The address's locks and the live trade items among the tokens, in one
 * statement, as readSharedTokenFlags() reads them. Safe inside a
 * transaction.
 */
export async function readWebTokenFlags(
  executor: DbOrTx,
  address: string,
  tokenIds: readonly number[],
  editedListing?: string,
): Promise<TokenFlags> {
  const flagsFor = await readSharedTokenFlags(executor, tokenIds, [address], editedListing);
  return flagsFor(address);
}

/**
 * The locks the addresses hold on the tokens and the tokens' live trade
 * items (liveItem()), in one statement, for judging several addresses'
 * tokens at once: the returned function gives one address's flags. Naming
 * the addresses lets the locks probe address_token_idx. Safe inside a
 * transaction. No tokens reads nothing.
 */
export async function readSharedTokenFlags(
  executor: DbOrTx,
  tokenIds: readonly number[],
  addresses: readonly string[],
  editedListing?: string,
): Promise<(address: string) => TokenFlags> {
  if (tokenIds.length === 0) {
    return () => ({ locked: new Set(), live: new Set() });
  }
  const rows = await executor
    .select({
      tokenId: sql<number>`${lockedObjekts.tokenId}`.as("token_id"),
      address: sql<string | null>`${lockedObjekts.address}`.as("address"),
    })
    .from(lockedObjekts)
    .where(
      and(
        eq(lockedObjekts.locked, true),
        inArray(lockedObjekts.address, [...addresses]),
        inArray(lockedObjekts.tokenId, [...tokenIds]),
      ),
    )
    .unionAll(
      executor
        .select({
          tokenId: sql<number>`${tradeOfferItems.tokenId}`.as("token_id"),
          address: sql<string | null>`null`.as("address"),
        })
        .from(tradeOfferItems)
        .where(and(liveItem(editedListing), inArray(tradeOfferItems.tokenId, [...tokenIds]))),
    );
  const live = new Set(rows.flatMap((row) => (row.address === null ? [row.tokenId] : [])));
  return (address: string): TokenFlags => ({
    locked: new Set(
      rows.flatMap((row) =>
        row.address !== null && isEqual(row.address, address) ? [row.tokenId] : [],
      ),
    ),
    live,
  });
}

/**
 * How many collections each range row matches, in the rows' order, using
 * the objekt index's filters: the row's `total`, which counts a collection
 * in several of its ranges once, and each range's own count in `perRange`,
 * then the same for only the ones with a Reprint Series version, each in
 * one pass over the collections.
 */
export async function countRangeMatches(
  rows: readonly (readonly RangeFilter[])[],
): Promise<RangeMatchCounts[]> {
  if (rows.length === 0) return [];
  const conditions = rows.map((ranges) => ranges.map(withRange));
  const counted = conditions
    // a single range's own count is its row's total
    .flatMap((wheres) => (wheres.length > 1 ? [or(...wheres), ...wheres] : wheres))
    .map((where) => sql`count(*) filter (where ${where})`);
  const counts = sql<number[]>`array[${sql.join(counted, sql`, `)}]::int[]`;
  const [every] = await indexer.select({ counts }).from(collections);
  const [reprinted] = await indexer
    .select({ counts })
    .from(collections)
    .where(withReprintVersion());

  let end = 0;
  return rows.map((ranges) => {
    const start = end;
    end += ranges.length > 1 ? ranges.length + 1 : ranges.length;
    const rowCounts = (read: Iterable<number> = []): RangeCounts => {
      // Bun returns an int[] as an Int32Array, which slices into more of them
      const [total, ...own] = Array.from(read).slice(start, end);
      if (total === undefined) throw new Error("missing range match counts");
      return { total, perRange: ranges.length > 1 ? own : [total] };
    };
    return { ...rowCounts(every?.counts), reprinted: rowCounts(reprinted?.counts) };
  });
}

/**
 * A posted want with exact and choice rows resolved to their collections'
 * indexer values.
 */
export type ResolvedWant = { count: number } & (
  | { kind: "exact"; objekt: ObjektAttributes; version: ObjektVersion | null }
  | { kind: "range"; ranges: RangeFilter[]; version: ObjektVersion | null }
  | { kind: "choice"; options: (ObjektAttributes & { version: ObjektVersion | null })[] }
);

/**
 * The collections the wants name: an exact row's, and every one a choice
 * row offers.
 */
function wantSlugs(wants: readonly TradeWant[]) {
  return wants.flatMap((want) => {
    switch (want.kind) {
      case "exact":
        return [want.slug];
      case "range":
        return [];
      case "choice":
        return want.options.map((option) => option.slug);
    }
  });
}

/**
 * Resolves exact and choice rows to their collections and checks every
 * range of every range row matches at least one, so a listing can't ask for
 * something nobody could give, nor hide a dead range behind a live one. Where
 * only reprints will do, only a collection with a Reprint Series version counts.
 * The first bad row, in posted order, decides the refusal.
 */
export async function resolveWants(wants: ListingOptionTerms["wants"]): Promise<ResolvedWant[]> {
  const slugs = wantSlugs(wants);
  const ranges = wants.flatMap((want, index) =>
    want.kind === "range" ? [{ index, ranges: want.ranges }] : [],
  );
  const rows = await indexer
    .select(indexedAttributeColumns)
    .from(collections)
    .where(inArray(collections.slug, slugs));
  const counts = await countRangeMatches(ranges.map((row) => row.ranges));

  const bySlug = new Map(rows.map((row) => [row.slug, row]));
  const matchCounts = new Map(ranges.map(({ index }, position) => [index, counts[position]]));
  const known = (slug: string, version: ObjektVersion | null) => {
    const objekt = bySlug.get(slug);
    if (!objekt) {
      throw new ExpectedError("listing_want_unknown" satisfies TradeErrorCode);
    }
    if (version === "reprint" && !hasReprint(objekt)) {
      throw new ExpectedError("listing_want_not_reprinted" satisfies TradeErrorCode);
    }
    return objekt;
  };
  return wants.map((want, index): ResolvedWant => {
    const { count } = want;
    switch (want.kind) {
      case "exact": {
        const { slug, version } = want;
        return { kind: "exact", count, version, objekt: known(slug, version) };
      }
      case "range": {
        const { version } = want;
        const matches = matchCounts.get(index);
        if (matches && rangeCounts(matches, version).perRange.includes(0)) {
          throw new ExpectedError("listing_range_empty" satisfies TradeErrorCode);
        }
        return { kind: "range", count, version, ranges: [...want.ranges] };
      }
      case "choice":
        return {
          kind: "choice",
          count,
          options: want.options.map(({ slug, version }) => ({ ...known(slug, version), version })),
        };
    }
  });
}

/**
 * Tokens the address can't give to the wants right now, as unusableTokensAt()
 * reads them.
 */
export async function unusableTokens(
  address: string,
  wants: readonly TradeWant[],
): Promise<TokenFlags> {
  return (await unusableTokensAt([address], wants))(address);
}

/**
 * Tokens each of the addresses can't give to the wants right now, in one
 * statement: the ones each address locked, and every token a live trade
 * holds among the collections the wants can take, matched on the item's
 * copied collection values. A live token can sit with someone other than
 * its sender, so the live side isn't narrowed by address and every address
 * shares it. Returns each address's flags.
 */
export async function unusableTokensAt(
  addresses: readonly string[],
  wants: readonly TradeWant[],
): Promise<(address: string) => TokenFlags> {
  if (addresses.length === 0) {
    return () => ({ locked: new Set(), live: new Set() });
  }
  const slugs = wantSlugs(wants);
  const rows = await db
    .select({
      address: sql<string | null>`${lockedObjekts.address}`.as("address"),
      tokenId: sql<number | null>`${lockedObjekts.tokenId}`.as("token_id"),
      flag: sql<"locked" | "live">`'locked'`.as("flag"),
    })
    .from(lockedObjekts)
    .where(and(inArray(lockedObjekts.address, [...addresses]), eq(lockedObjekts.locked, true)))
    .unionAll(
      db
        .select({
          address: sql<string | null>`null`.as("address"),
          tokenId: sql<number | null>`${tradeOfferItems.tokenId}`.as("token_id"),
          flag: sql<"locked" | "live">`'live'`.as("flag"),
        })
        .from(tradeOfferItems)
        .where(
          and(
            eq(tradeOfferItems.live, true),
            or(
              slugs.length ? inArray(tradeOfferItems.slug, slugs) : undefined,
              ...wants.flatMap((want) =>
                want.kind === "range" ? want.ranges.map(itemRangeConditions) : [],
              ),
            ),
          ),
        ),
    );
  const live = new Set(
    rows.flatMap((row) => (row.flag === "live" && row.tokenId !== null ? [row.tokenId] : [])),
  );
  const locked = Map.groupBy(
    rows.flatMap((row) =>
      row.flag === "locked" && row.address !== null && row.tokenId !== null
        ? [{ address: addr(row.address), tokenId: row.tokenId }]
        : [],
    ),
    (row) => row.address,
  );
  return (address) => ({
    locked: new Set(locked.get(addr(address))?.map((row) => row.tokenId)),
    live,
  });
}

/**
 * A range's conditions on a trade item's copied collection values, as
 * withRange() puts them on the indexer's collections.
 */
function itemRangeConditions(filter: RangeFilter) {
  return and(
    // a member matches any member the item's collection names, as matchesRange() checks
    ...(filter.member.length ? [arrayOverlaps(tradeOfferItems.members, filter.member)] : []),
    ...(
      [
        [tradeOfferItems.artist, filter.artist],
        [tradeOfferItems.season, filter.season],
        [tradeOfferItems.class, filter.class],
        [tradeOfferItems.onOffline, filter.on_offline],
      ] as const
    ).flatMap(([column, values]) => (values.length ? [inArray(column, values)] : [])),
  );
}

/**
 * The address's usable copies of every collection the wants could take.
 * Usable means transferable, not locked and not in a live trade; those are
 * dropped before counting, so `owned` is every usable copy. Copies of a
 * collection are interchangeable to every row and no allocation uses more
 * than `n` (the listing's total wanted count), so only the top `n` of each
 * collection by serial (highest first) come back, which bounds the read for
 * big holders without changing what the allocation fills. That holds for
 * the rows asking for one version among copies of that version, so each
 * version asked for is a read of its own (`version`, null for the rows that
 * take either), and a copy can come back from two. A caller that has
 * read unusableTokens() for these wants, or for more, passes them as
 * `unusable`.
 */
export async function readCandidates(
  address: string,
  wants: readonly TradeWant[],
  n: number,
  unusable?: TokenFlags,
) {
  if (wants.length === 0) return [];
  const { locked, live } = unusable ?? (await unusableTokens(address, wants));
  const excluded = [...locked, ...live].map(String);
  const reads = [];
  // one at a time, since each reads the indexer
  for (const [version, rows] of Map.groupBy(
    wants.flatMap(singleVersionWants),
    (want) => want.version,
  )) {
    reads.push(await readVersionCandidates(address, rows, version, n, excluded));
  }
  return reads.flat();
}

// readCandidates() for the rows that take one version, or either
async function readVersionCandidates(
  address: string,
  wants: readonly TradeWant[],
  version: ObjektVersion | null,
  n: number,
  excluded: string[],
) {
  const slugs = wantSlugs(wants);
  const usable = indexer.$with("usable").as(
    indexer
      .select({
        tokenId: objekts.id,
        serial: objekts.serial,
        collectionId: objekts.collectionId,
        ...indexedAttributeColumns,
        owned: sql<number>`count(*) over (partition by ${objekts.collectionId})::int`
          .mapWith(Number)
          .as("owned"),
        // left uncast, so Postgres can stop each partition at `n`
        rank: sql<number>`row_number() over (partition by ${objekts.collectionId} order by ${objekts.serial} desc, ${objekts.id}::int)`
          .mapWith(Number)
          .as("rank"),
      })
      .from(objekts)
      .innerJoin(collections, eq(objekts.collectionId, collections.id))
      .where(
        and(
          eq(objekts.owner, addr(address)),
          eq(objekts.transferable, true),
          excluded.length ? notInArray(objekts.id, excluded) : undefined,
          ...(await withVersion(addr(address), version)),
          withWantMatch(
            wants.flatMap((want) => (want.kind === "range" ? want.ranges : [])),
            slugs,
          ),
        ),
      ),
  );
  return (
    (
      await indexer
        .with(usable)
        .select()
        .from(usable)
        .where(lte(usable.rank, n))
        // a stable order keeps each row's short count the same across refetches
        .orderBy(usable.collectionId, usable.rank)
    ).map(({ tokenId, serial, collectionId, owned, rank: _, ...attributes }) => ({
      tokenId: Number(tokenId),
      serial,
      version,
      collectionId,
      owned,
      attributes,
    }))
  );
}
