import { isFormerMember } from "@/lib/universal/former-members";
import { seasonSort } from "@/lib/universal/seasons";
import type { ValidArtist } from "@apollo/cosmo/types/common";

type GridEditionDef = {
  edition: 1 | 2 | 3;
  numbers: readonly string[];
  rewards: readonly [string, string];
};

const EDITION_NUMBERS = {
  1: ["101", "102", "103", "104", "105", "106", "107", "108"],
  2: ["109", "110", "111", "112", "113", "114", "115", "116"],
  3: ["117", "118", "119", "120"],
} satisfies Record<1 | 2 | 3, readonly string[]>;

const STANDARD_EDITIONS: readonly GridEditionDef[] = [
  { edition: 1, numbers: EDITION_NUMBERS[1], rewards: ["201", "202"] },
  { edition: 2, numbers: EDITION_NUMBERS[2], rewards: ["203", "204"] },
  { edition: 3, numbers: EDITION_NUMBERS[3], rewards: ["205", "206"] },
];

// tripleS Atom01 grids predate the standard reward numbering
const ATOM01_EDITIONS: readonly GridEditionDef[] = [
  { edition: 1, numbers: EDITION_NUMBERS[1], rewards: ["201", "202"] },
  { edition: 2, numbers: EDITION_NUMBERS[2], rewards: ["216", "217"] },
  { edition: 3, numbers: EDITION_NUMBERS[3], rewards: ["218", "219"] },
];

const IDNTT_EDITIONS: readonly GridEditionDef[] = [
  { edition: 1, numbers: EDITION_NUMBERS[1], rewards: ["301", "302"] },
];

const IDNTT_UNIT_NO = "401";

/**
 * The class of objekt that grids consume for the given artist.
 */
export function sourceClassFor(artist: ValidArtist): "First" | "Basic" {
  return artist === "idntt" ? "Basic" : "First";
}

/**
 * The unit-tier collection number for the given artist, or null when the
 * artist has no unit mechanic.
 */
function unitNoFor(artist: ValidArtist): string | null {
  return artist === "idntt" ? IDNTT_UNIT_NO : null;
}

/**
 * Whether the artist's grids have a unit tier. A unit pairs two members, so its counts are never
 * one member's alone.
 */
export function hasUnits(artist: ValidArtist) {
  return unitNoFor(artist) !== null;
}

/**
 * The edition recipes that can exist for the given artist and season. Which
 * editions actually exist is derived from the catalog in buildGridLedger.
 */
function editionDefsFor(artist: ValidArtist, season: string): readonly GridEditionDef[] {
  if (artist === "idntt") return IDNTT_EDITIONS;
  if (artist === "tripleS" && season === "Atom01") return ATOM01_EDITIONS;
  return STANDARD_EDITIONS;
}

const rewardNosCache = new Map<readonly GridEditionDef[], ReadonlySet<string>>();

/**
 * The reward collection numbers declared by the artist/season's recipes.
 */
function rewardNumbersFor(artist: ValidArtist, season: string) {
  const defs = editionDefsFor(artist, season);
  return getOrCreate(rewardNosCache, defs, () => new Set(defs.flatMap((def) => [...def.rewards])));
}

export type GridCatalogRow = {
  season: string;
  member: string;
  // every member the collection names; a Unit's also holds its pairing label
  members: string[];
  class: string;
  collectionNo: string;
  slug: string;
  frontImage: string;
  frontImageVersion: string | null;
};

export type GridOwnedRow = {
  season: string;
  member: string;
  class: string;
  collectionNo: string;
  transferable: boolean;
  count: number;
};

export type GridOwnedToken = {
  season: string;
  member: string;
  collectionNo: string;
  tokenId: string;
  serial: number;
  transferable: boolean;
};

export type GridMemberRef = {
  name: string;
  alias: string;
  sortOrder: number;
};

// one owned copy; its full collectionNo keeps the A/Z designation pooled into a number
export type GridToken = {
  tokenId: string;
  serial: number;
  collectionNo: string;
};

export type NumberPool = {
  collectionNo: string;
  slug: string;
  // every collection pooled into this number, the Z one first
  slugs: string[];
  frontImage: string;
  frontImageVersion: string | null;
  usable: number;
  total: number;
  nonTransferable: GridToken[];
  // matched against the viewer's locked set, and what a listing can offer
  transferable: GridToken[];
};

export type RewardPool = {
  collectionNo: string;
  // null when the reward collection hasn't been minted yet
  collection: CatalogEntry | null;
  owned: number;
};

export type GridDeficit = {
  collectionNo: string;
  slug: string;
  needed: number;
};

export type EditionLedger = {
  edition: 1 | 2 | 3;
  numbers: NumberPool[];
  completable: number;
  deficits: GridDeficit[];
  rewards: [RewardPool, RewardPool];
};

export type SeasonLedger = {
  season: string;
  editions: EditionLedger[];
};

export type MemberLedger = {
  member: string;
  seasons: SeasonLedger[];
};

export type UnitCapacity = {
  member: string;
  ownedUnits: number;
  // Special Grids a Unit can take, a set of one transferable copy of each reward Special
  specialGrids: number;
  // those left after keeping a copy of each reward
  spareSpecialGrids: number;
};

export type UnitPair = {
  members: [string, string];
  slug: string;
  owned: number;
  achievable: boolean;
};

export type UnitSeasonLedger = {
  season: string;
  maxUnits: number;
  capacities: UnitCapacity[];
  pairs: UnitPair[];
};

export type GridLedger = {
  artist: ValidArtist;
  members: MemberLedger[];
  units: UnitSeasonLedger[] | null;
};

// one season of a member as the pickers show it, from counts alone
export type SeasonSummary = {
  season: string;
  completable: number;
  // the numbers held at least once, of every number its editions take
  held: number;
  numbers: number;
  specials: number;
};

export type MemberSummary = {
  member: string;
  completable: number;
  specials: number;
  seasons: SeasonSummary[];
};

/**
 * What the grid page shows before a season is opened: every member and season the account holds,
 * each with how many grids it can complete and how many reward Specials it owns.
 */
export type GridSummary = {
  members: MemberSummary[];
  units: UnitSeasonLedger[] | null;
};

export type GridLedgerInput = {
  artist: ValidArtist;
  catalog: GridCatalogRow[];
  owned: GridOwnedRow[];
  sourceTokens: GridOwnedToken[];
  memberOrder: GridMemberRef[];
};

function stripNo(collectionNo: string) {
  return collectionNo.slice(0, -1);
}

function designationOf(collectionNo: string) {
  return collectionNo.slice(-1).toUpperCase();
}

function getOrCreate<K, V>(map: Map<K, V>, key: K, create: () => V): V {
  let value = map.get(key);
  if (value === undefined) {
    value = create();
    map.set(key, value);
  }
  return value;
}

/**
 * Comparator ordering members canonically, unknown names last alphabetically.
 */
function memberSortFor(memberOrder: GridMemberRef[]) {
  const sortOrders = new Map(memberOrder.map((m) => [m.name, m.sortOrder]));
  return (a: string, b: string) =>
    (sortOrders.get(a) ?? Number.MAX_SAFE_INTEGER) -
      (sortOrders.get(b) ?? Number.MAX_SAFE_INTEGER) || a.localeCompare(b);
}

/**
 * Two-level map keyed by member then season, so names with spaces are safe.
 */
class MemberSeasonMap<T> {
  private map = new Map<string, Map<string, T>>();

  get(member: string, season: string): T | undefined {
    return this.map.get(member)?.get(season);
  }

  getOrCreate(member: string, season: string, create: () => T): T {
    const seasons = getOrCreate(this.map, member, () => new Map<string, T>());
    return getOrCreate(seasons, season, create);
  }

  *entries(): IterableIterator<[string, string, T]> {
    for (const [member, seasons] of this.map) {
      for (const [season, value] of seasons) {
        yield [member, season, value];
      }
    }
  }
}

type SourcePool = { transferable: number; total: number };
type RewardCount = { transferable: number; nonTransferable: number };
type CatalogEntry = Pick<GridCatalogRow, "slug" | "frontImage" | "frontImageVersion">;
type SourceEntry = CatalogEntry & Pick<NumberPool, "slugs">;
type UnitEntry = Pick<GridCatalogRow, "slug" | "members">;

/**
 * Builds an artist's grid ledger from indexer-derived rows: every member and season the owned
 * rows name, so rows read for one member or one season build that part alone.
 */
export function buildGridLedger(input: GridLedgerInput): GridLedger {
  const { artist, catalog, owned, sourceTokens, memberOrder } = input;
  const sourceClass = sourceClassFor(artist);
  const unitNo = unitNoFor(artist);

  const { sourceCatalog, rewardCatalog, unitCatalog } = indexCatalog(catalog, sourceClass, unitNo);
  const { sourceCounts, rewardCounts, unitCounts } = indexOwned(owned, sourceClass, unitNo);
  const { nonTransferableByPool, transferableByPool } = indexSourceTokens(sourceTokens);

  const memberSeasons = relevantMemberSeasons(artist, sourceCounts, rewardCounts);
  const memberSort = memberSortFor(memberOrder);

  const members: MemberLedger[] = [];
  for (const [member, ownedSeasons] of [...memberSeasons.entries()].sort((a, b) =>
    memberSort(a[0], b[0]),
  )) {
    const seasons: SeasonLedger[] = [];

    for (const season of [...ownedSeasons].sort(seasonSort)) {
      const catalogNumbers = sourceCatalog.get(member, season);
      if (!catalogNumbers) continue;

      const seasonPools = {
        pools: sourceCounts.get(member, season),
        nonTransferable: nonTransferableByPool.get(member, season),
        transferable: transferableByPool.get(member, season),
      };
      const rewards = rewardCounts.get(member, season);
      const rewardEntries = rewardCatalog.get(member, season);

      const editions: EditionLedger[] = [];
      for (const def of editionDefsFor(artist, season)) {
        const numbers = editionPools(def, catalogNumbers, seasonPools);
        if (numbers === null) continue;

        editions.push({
          edition: def.edition,
          numbers,
          ...completion(numbers),
          rewards: [
            rewardPool(def.rewards[0], rewardEntries, rewards),
            rewardPool(def.rewards[1], rewardEntries, rewards),
          ],
        });
      }

      if (editions.length > 0) {
        seasons.push({ season, editions });
      }
    }

    if (seasons.length > 0) {
      members.push({ member, seasons });
    }
  }

  return {
    artist,
    members,
    units:
      unitNo !== null
        ? buildUnitLedgers({
            artist,
            unitCatalog,
            unitCounts,
            rewardCounts,
            memberOrder,
          })
        : null,
  };
}

/**
 * Reduces a ledger to its summary (GridSummary). The counts need no source tokens, so a ledger
 * built without them summarises the same.
 */
export function summarizeGrid(ledger: GridLedger): GridSummary {
  return {
    members: ledger.members.map(({ member, seasons }) => {
      const summaries = seasons.map(({ season, editions }) => ({
        season,
        completable: sum(editions, (edition) => edition.completable),
        held: sum(editions, (edition) => edition.numbers.filter((pool) => pool.usable > 0).length),
        numbers: sum(editions, (edition) => edition.numbers.length),
        specials: sum(editions, (edition) => edition.rewards[0].owned + edition.rewards[1].owned),
      }));
      return {
        member,
        completable: sum(summaries, (season) => season.completable),
        specials: sum(summaries, (season) => season.specials),
        seasons: summaries,
      };
    }),
    units: ledger.units,
  };
}

function sum<T>(items: readonly T[], value: (item: T) => number) {
  return items.reduce((total, item) => total + value(item), 0);
}

/**
 * Catalog lookups: source-class entry per stripped number (Z preferred over A, naming both),
 * Z-designation Special entries, and idntt units by pairing label per season.
 */
function indexCatalog(
  catalog: GridCatalogRow[],
  sourceClass: "First" | "Basic",
  unitNo: string | null,
) {
  const sourceCatalog = new MemberSeasonMap<Map<string, SourceEntry>>();
  const rewardCatalog = new MemberSeasonMap<Map<string, CatalogEntry>>();
  const unitCatalog = new Map<string, Map<string, UnitEntry>>();

  for (const row of catalog) {
    const no = stripNo(row.collectionNo);
    const isZ = designationOf(row.collectionNo) === "Z";
    const entry = {
      slug: row.slug,
      frontImage: row.frontImage,
      frontImageVersion: row.frontImageVersion,
    };

    if (row.class === sourceClass) {
      const numbers = sourceCatalog.getOrCreate(row.member, row.season, () => new Map());
      const slugs = numbers.get(no)?.slugs ?? [];
      // the Z collection is the number's entry and leads its slugs
      if (isZ) numbers.set(no, { ...entry, slugs: [row.slug, ...slugs] });
      else if (slugs.length === 0) numbers.set(no, { ...entry, slugs: [row.slug] });
      else slugs.push(row.slug);
    } else if (row.class === "Special" && isZ) {
      rewardCatalog.getOrCreate(row.member, row.season, () => new Map()).set(no, entry);
    } else if (row.class === "Unit" && no === unitNo) {
      getOrCreate(unitCatalog, row.season, () => new Map()).set(row.member, {
        slug: row.slug,
        members: row.members,
      });
    }
  }

  return { sourceCatalog, rewardCatalog, unitCatalog };
}

/**
 * Owned counts: source pools split transferable/total, Z-designation reward
 * specials split transferable/non-transferable, unit counts per pair string.
 */
function indexOwned(owned: GridOwnedRow[], sourceClass: "First" | "Basic", unitNo: string | null) {
  const sourceCounts = new MemberSeasonMap<Map<string, SourcePool>>();
  const rewardCounts = new MemberSeasonMap<Map<string, RewardCount>>();
  const unitCounts = new Map<string, Map<string, number>>();

  for (const row of owned) {
    const no = stripNo(row.collectionNo);

    if (row.class === sourceClass) {
      const pools = sourceCounts.getOrCreate(row.member, row.season, () => new Map());
      const pool = getOrCreate(pools, no, () => ({
        transferable: 0,
        total: 0,
      }));
      pool.total += row.count;
      if (row.transferable) pool.transferable += row.count;
    } else if (row.class === "Special" && designationOf(row.collectionNo) === "Z") {
      const rewards = rewardCounts.getOrCreate(row.member, row.season, () => new Map());
      const pool = getOrCreate(rewards, no, () => ({
        transferable: 0,
        nonTransferable: 0,
      }));
      if (row.transferable) pool.transferable += row.count;
      else pool.nonTransferable += row.count;
    } else if (row.class === "Unit" && no === unitNo) {
      const pairs = getOrCreate(unitCounts, row.season, () => new Map());
      pairs.set(row.member, (pairs.get(row.member) ?? 0) + row.count);
    }
  }

  return { sourceCounts, rewardCounts, unitCounts };
}

/**
 * Source tokens split per pool, each lowest serial first: non-transferable copies feed the include
 * toggle, transferable ones feed locked matching in the viewer's browser and what a listing offers.
 */
function indexSourceTokens(sourceTokens: GridOwnedToken[]) {
  const nonTransferableByPool = new MemberSeasonMap<Map<string, GridToken[]>>();
  const transferableByPool = new MemberSeasonMap<Map<string, GridToken[]>>();

  for (const token of sourceTokens) {
    const pools = (token.transferable ? transferableByPool : nonTransferableByPool).getOrCreate(
      token.member,
      token.season,
      () => new Map(),
    );
    getOrCreate(pools, stripNo(token.collectionNo), () => []).push({
      tokenId: token.tokenId,
      serial: token.serial,
      collectionNo: token.collectionNo,
    });
  }
  for (const byPool of [nonTransferableByPool, transferableByPool]) {
    for (const [, , pools] of byPool.entries()) {
      for (const tokens of pools.values()) {
        tokens.sort((a, b) => a.serial - b.serial);
      }
    }
  }

  return { nonTransferableByPool, transferableByPool };
}

/**
 * The ledger includes every member+season the target owns relevant objekts in.
 */
function relevantMemberSeasons(
  artist: ValidArtist,
  sourceCounts: MemberSeasonMap<Map<string, SourcePool>>,
  rewardCounts: MemberSeasonMap<Map<string, RewardCount>>,
): Map<string, Set<string>> {
  const memberSeasons = new Map<string, Set<string>>();
  const markRelevant = (member: string, season: string) =>
    getOrCreate(memberSeasons, member, () => new Set<string>()).add(season);

  for (const [member, season] of sourceCounts.entries()) {
    markRelevant(member, season);
  }
  for (const [member, season, rewards] of rewardCounts.entries()) {
    // event specials are counted too, but only grid rewards make a season relevant
    const rewardNos = rewardNumbersFor(artist, season);
    if ([...rewards.keys()].some((no) => rewardNos.has(no))) {
      markRelevant(member, season);
    }
  }

  return memberSeasons;
}

/**
 * Assembles an edition's number pools, or null when the edition doesn't exist
 * for this member+season (its full number set must be in the catalog).
 */
function editionPools(
  def: GridEditionDef,
  catalogNumbers: Map<string, SourceEntry>,
  season: {
    pools: Map<string, SourcePool> | undefined;
    nonTransferable: Map<string, GridToken[]> | undefined;
    transferable: Map<string, GridToken[]> | undefined;
  },
): NumberPool[] | null {
  const numbers: NumberPool[] = [];
  for (const no of def.numbers) {
    const entry = catalogNumbers.get(no);
    if (entry === undefined) return null;

    const pool = season.pools?.get(no);
    numbers.push({
      collectionNo: no,
      slug: entry.slug,
      slugs: entry.slugs,
      frontImage: entry.frontImage,
      frontImageVersion: entry.frontImageVersion,
      usable: pool?.transferable ?? 0,
      total: pool?.total ?? 0,
      nonTransferable: season.nonTransferable?.get(no) ?? [],
      transferable: season.transferable?.get(no) ?? [],
    });
  }
  return numbers;
}

/**
 * The copies still needed per number pool to complete `target` grids in total.
 */
export function deficitsFor(numbers: NumberPool[], target: number): GridDeficit[] {
  return numbers
    .filter((n) => n.usable < target)
    .map((n) => ({
      collectionNo: n.collectionNo,
      slug: n.slug,
      needed: target - n.usable,
    }));
}

/**
 * The copies an edition can give away and still complete `target` grids, at most `limit` of them.
 * A pool spares what it holds beyond the target, from its transferable copies not in `held` (the
 * owner's locked objekts and those live in a trade, which stay as the grid's own), highest serial
 * first. Under the limit the pools with the most to spare give first, one copy at a time.
 */
export function sparesFor(
  numbers: NumberPool[],
  target: number,
  held: ReadonlySet<number>,
  limit: number,
): GridToken[] {
  const pools = numbers.map((pool) =>
    pool.transferable
      .filter((token) => !held.has(Number(token.tokenId)))
      .toReversed()
      .slice(0, Math.max(0, pool.usable - target)),
  );

  const spares: GridToken[] = [];
  while (spares.length < limit) {
    const fullest = pools.reduce((a, b) => (b.length > a.length ? b : a));
    const token = fullest.shift();
    if (token === undefined) break;
    spares.push(token);
  }
  return spares;
}

/**
 * Derive the completable count and next-grid deficits for an edition's pools.
 * The deficit for grid #completable+1 is always exactly one copy per number.
 */
function completion(numbers: NumberPool[]) {
  const completable = Math.min(...numbers.map((n) => n.usable));
  return { completable, deficits: deficitsFor(numbers, completable + 1) };
}

function rewardPool(
  collectionNo: string,
  entries: Map<string, CatalogEntry> | undefined,
  counts: Map<string, RewardCount> | undefined,
): RewardPool {
  const entry = entries?.get(collectionNo);
  const pool = counts?.get(collectionNo);
  return {
    collectionNo,
    collection: entry ?? null,
    owned: pool ? pool.transferable + pool.nonTransferable : 0,
  };
}

function buildUnitLedgers(input: {
  artist: ValidArtist;
  unitCatalog: Map<string, Map<string, UnitEntry>>;
  unitCounts: Map<string, Map<string, number>>;
  rewardCounts: MemberSeasonMap<Map<string, RewardCount>>;
  memberOrder: GridMemberRef[];
}): UnitSeasonLedger[] {
  const { artist, unitCatalog, unitCounts, rewardCounts, memberOrder } = input;
  const memberSort = memberSortFor(memberOrder);

  /**
   * A former member's alias passes to a new one, so an alias alone can mean either. The unit's own
   * members decide, and one that names nobody means whoever has the alias now. An alias nobody has
   * stays as it is.
   */
  const memberFor = (alias: string, named: string[]) => {
    const holders = memberOrder.filter((m) => m.alias === alias);
    const holder =
      holders.find((m) => named.includes(m.name)) ?? holders.find((m) => !isFormerMember(m));
    return holder?.name ?? alias;
  };

  const ledgers: UnitSeasonLedger[] = [];
  for (const [season, units] of unitCatalog) {
    const ownedPairs = unitCounts.get(season);
    const rewardNos = rewardNumbersFor(artist, season);

    const capacities = new Map<string, UnitCapacity>();
    const capacityFor = (member: string) =>
      getOrCreate(capacities, member, () => ({
        member,
        ownedUnits: 0,
        ...countSpecialGrids(rewardNos, rewardCounts.get(member, season)),
      }));

    const pairs: UnitPair[] = [];
    for (const [pairString, unit] of units) {
      // "idN X idM"; COSMO writes the x in either case
      const [aliasA, aliasB] = pairString.split(/ x /i);
      if (!aliasA || !aliasB) continue;

      const owned = ownedPairs?.get(pairString) ?? 0;
      const a = capacityFor(memberFor(aliasA, unit.members));
      const b = capacityFor(memberFor(aliasB, unit.members));
      a.ownedUnits += owned;
      b.ownedUnits += owned;

      pairs.push({
        members: [a.member, b.member],
        slug: unit.slug,
        owned,
        achievable: a.specialGrids >= 1 && b.specialGrids >= 1,
      });
    }

    const sortedCapacities = [...capacities.values()]
      .filter((c) => c.ownedUnits > 0 || c.specialGrids > 0)
      .sort((a, b) => memberSort(a.member, b.member));

    if (sortedCapacities.length === 0) continue;

    ledgers.push({
      season,
      maxUnits: sum(pairingGroups(pairs), (group) =>
        computeMaxUnits(group.map((member) => capacityFor(member).specialGrids)),
      ),
      capacities: sortedCapacities,
      pairs: pairs.sort(
        (a, b) => memberSort(a.members[0], b.members[0]) || memberSort(a.members[1], b.members[1]),
      ),
    });
  }

  return ledgers.sort((a, b) => seasonSort(a.season, b.season));
}

/**
 * Counts a member's Special Grids in a season. The reward they hold the fewest copies of limits
 * them, so two copies of one number make none.
 */
function countSpecialGrids(
  rewardNos: ReadonlySet<string>,
  rewards: Map<string, RewardCount> | undefined,
): Pick<UnitCapacity, "specialGrids" | "spareSpecialGrids"> {
  const pools = [...rewardNos].map(
    (no) => rewards?.get(no) ?? { transferable: 0, nonTransferable: 0 },
  );
  return {
    specialGrids: Math.min(...pools.map((pool) => pool.transferable)),
    // a non-transferable copy is the one kept
    spareSpecialGrids: Math.min(
      ...pools.map((pool) =>
        pool.nonTransferable > 0 ? pool.transferable : Math.max(0, pool.transferable - 1),
      ),
    ),
  };
}

/**
 * Splits a season's members into groups that only pair among themselves: one group of everyone
 * where every member pairs with every other, or two members each where partners are fixed.
 */
function pairingGroups(pairs: UnitPair[]): string[][] {
  const groups = new Map<string, Set<string>>();
  for (const {
    members: [a, b],
  } of pairs) {
    const merged = new Set([...(groups.get(a) ?? [a]), ...(groups.get(b) ?? [b])]);
    for (const member of merged) groups.set(member, merged);
  }
  return [...new Set(groups.values())].map((group) => [...group]);
}

/**
 * The most Units a group can make when any two of its members pair, as often as they like, and
 * each Unit takes a Special Grid from both: min(⌊S/2⌋, S − max).
 */
export function computeMaxUnits(specialGrids: number[]): number {
  const total = sum(specialGrids, (count) => count);
  return Math.min(Math.floor(total / 2), total - Math.max(...specialGrids));
}

/**
 * Recompute an edition with the given non-transferable tokens counted as usable.
 * View-local: the selection is never persisted.
 */
export function applyGridOverrides(
  edition: EditionLedger,
  includedTokenIds: ReadonlySet<string>,
): EditionLedger {
  if (includedTokenIds.size === 0) return edition;

  const numbers = edition.numbers.map((pool) => {
    const included = pool.nonTransferable.filter((t) => includedTokenIds.has(t.tokenId)).length;
    return included > 0 ? { ...pool, usable: pool.usable + included } : pool;
  });
  return { ...edition, numbers, ...completion(numbers) };
}

/**
 * Count the viewer's locked (yet transferable) copies across an edition's
 * pools, used to size and gate the exclude-locked toggle.
 */
export function lockedCountFor(
  edition: EditionLedger,
  lockedTokenIds: ReadonlySet<number>,
): number {
  return edition.numbers.reduce(
    (acc, pool) =>
      acc + pool.transferable.filter((token) => lockedTokenIds.has(Number(token.tokenId))).length,
    0,
  );
}

/**
 * Recompute an edition with the viewer's locked copies removed from usable.
 * Locked objekts stay transferable, so they count towards grids unless the
 * viewer opts to hold them back. View-local, like applyGridOverrides.
 */
export function excludeLockedTokens(
  edition: EditionLedger,
  lockedTokenIds: ReadonlySet<number>,
): EditionLedger {
  const numbers = edition.numbers.map((pool) => {
    const locked = pool.transferable.filter((token) =>
      lockedTokenIds.has(Number(token.tokenId)),
    ).length;
    return locked > 0 ? { ...pool, usable: Math.max(0, pool.usable - locked) } : pool;
  });
  return { ...edition, numbers, ...completion(numbers) };
}
