import type { SearchMatch } from "@/lib/universal/objekt-search";
import type { IndexSort } from "@/lib/universal/sorts";
import { REPRINT_ARTISTS, REPRINT_SEASONS, reprintLineup } from "@apollo/cosmo/reprints";
import {
  isMemberSort,
  isMintSort,
  type MintSort,
  type ValidArtist,
  type ValidOnlineType,
  type ValidSort,
} from "@apollo/cosmo/types/common";
import { collections, collectionStats, members, objekts } from "@apollo/database/indexer/schema";
import type { RangeFilter } from "@apollo/trades/range";
import { and, arrayOverlaps, asc, desc, eq, gte, inArray, or, type SQL, sql } from "drizzle-orm";
import type { PgColumn, PgSelect } from "drizzle-orm/pg-core";
import { indexer } from "../db/indexer";

/**
 * Orders by mint count, which includes objekts that have since been spun.
 * Requires a join on collection_stats. Collections without stats sort last.
 */
export function mintOrder(sort: MintSort) {
  return sort === "mintsAsc"
    ? sql`${collectionStats.objektCount} asc nulls last`
    : sql`${collectionStats.objektCount} desc nulls last`;
}

/**
 * Sorts that order collections by a count, the owner's copies or the collection's mints, so every
 * copy of one collection sits together.
 */
export type CountSort = "duplicatesDesc" | MintSort;

export function isCountSort(sort: ValidSort): sort is CountSort {
  return sort === "duplicatesDesc" || isMintSort(sort);
}

/**
 * Sorts that order objekts by a column of their collection, so every copy of one collection
 * sits together.
 */
export type CollectionOrderSort = "noAscending" | "noDescending" | "memberAsc" | "memberDesc";

export function isCollectionOrderSort(sort: ValidSort): sort is CollectionOrderSort {
  return sort === "noAscending" || sort === "noDescending" || isMemberSort(sort);
}

/**
 * Sorting for the sorts by an objekt's own column, which an owner index already orders.
 * Each ends on objekts.id, because objekts tie on arrival and on serial, and OFFSET paging would
 * otherwise repeat or skip them.
 */
export function withObjektSort<T extends PgSelect>(
  qb: T,
  sort: Exclude<ValidSort, CountSort | CollectionOrderSort>,
  // a page of objekts read in a subquery is sorted by the subquery's columns
  columns: Record<"id" | "receivedAt" | "serial", PgColumn> = objekts,
) {
  switch (sort) {
    case "newest":
      return qb.orderBy(desc(columns.receivedAt), asc(columns.id));
    case "oldest":
      return qb.orderBy(asc(columns.receivedAt), asc(columns.id));
    case "serialAsc":
      return qb.orderBy(asc(columns.serial), asc(columns.id));
    case "serialDesc":
      return qb.orderBy(desc(columns.serial), asc(columns.id));
  }
}

/**
 * Sorting for objekts index. Use collection.id to stabilize the sort.
 */
export function withObjektIndexSort<T extends PgSelect>(qb: T, sort: IndexSort) {
  switch (sort) {
    case "newest":
      return qb.orderBy(desc(collections.createdAt), asc(collections.id));
    case "oldest":
      return qb.orderBy(asc(collections.createdAt), asc(collections.id));
    case "noAscending":
      return qb.orderBy(asc(collections.collectionNo), asc(collections.id));
    case "noDescending":
      return qb.orderBy(desc(collections.collectionNo), asc(collections.id));
    case "memberAsc":
      return qb.orderBy(
        sql`${members.sortOrder} asc nulls last`,
        desc(collections.createdAt),
        asc(collections.id),
      );
    case "memberDesc":
      return qb.orderBy(
        sql`${members.sortOrder} desc nulls last`,
        desc(collections.createdAt),
        asc(collections.id),
      );
    case "mintsAsc":
    case "mintsDesc":
      return qb.orderBy(mintOrder(sort), asc(collections.id));
  }
}

/**
 * Filter by class.
 */
export function withClass(classes: string[]) {
  const [first] = classes;
  if (first === undefined) return [];
  if (classes.length === 1) return [eq(collections.class, first)];
  return [inArray(collections.class, classes)];
}

/**
 * Filter by season.
 */
export function withSeason(seasons: string[]) {
  const [first] = seasons;
  if (first === undefined) return [];
  if (seasons.length === 1) return [eq(collections.season, first)];
  return [inArray(collections.season, seasons)];
}

/**
 * Filter by online type.
 */
export function withOnlineType(onlineTypes: ValidOnlineType[]) {
  const [first] = onlineTypes;
  if (first === undefined) return [];
  if (onlineTypes.length === 1) return [eq(collections.onOffline, first)];
  return [inArray(collections.onOffline, onlineTypes)];
}

/**
 * Filter by member: a collection matches when it names any of them, so a Unit
 * collection matches each of its members.
 */
export function withMember(members: string[] | null | undefined) {
  return members && members.length > 0 ? [arrayOverlaps(collections.members, members)] : [];
}

/**
 * Filter by artist.
 */
export function withArtist(artist: ValidArtist | undefined | null) {
  return artist ? [eq(collections.artist, artist.toLowerCase())] : [];
}

/**
 * Filter by artist.
 */
export function withSelectedArtists(artists: string[] | undefined | null) {
  if (!artists) return [];
  return artists.length > 0
    ? [
        inArray(
          collections.artist,
          artists.map((a) => a.toLowerCase()),
        ),
      ]
    : [];
}

/**
 * Filter by collection number.
 */
export function withCollections(selected: string[] | null | undefined) {
  return selected && selected.length > 0 ? [inArray(collections.collectionNo, selected)] : [];
}

/**
 * Filter to the collections a range covers: every narrowed column holds the
 * collection's value, as matchesRange() checks an objekt.
 */
export function withRange(filter: RangeFilter) {
  return and(
    ...withSelectedArtists(filter.artist),
    ...withMember(filter.member),
    ...withCollections(filter.collectionNo),
    ...withSeason(filter.season),
    ...withClass(filter.class),
    ...withOnlineType(filter.on_offline),
  );
}

/**
 * Whether decide-reprints judges the collection's mints.
 */
export const isJudged = and(
  inArray(collections.season, REPRINT_SEASONS),
  inArray(collections.artist, REPRINT_ARTISTS),
  eq(collections.onOffline, "online"),
);

/**
 * Filter to the collections with a Reprint Series version, as hasReprint() decides.
 */
export function withReprintVersion() {
  return and(
    // first, since it rules most collections out at once
    isJudged,
    or(
      ...reprintLineup().map(({ artist, season, specials, doubles }) =>
        and(
          eq(collections.artist, artist),
          eq(collections.season, season),
          or(
            inArray(collections.class, ["First", "Premier"]),
            and(eq(collections.class, "Special"), inArray(collections.collectionNo, specials)),
            and(eq(collections.class, "Double"), inArray(collections.collectionNo, doubles)),
          ),
        ),
      ),
    ),
  );
}

/**
 * Filter to the collections a want row takes, as fitsWant() matches them:
 * those any of its ranges covers, or the ones its slugs name.
 */
export function withWantMatch(ranges: readonly RangeFilter[], slugs: readonly string[]) {
  return or(
    ...ranges.map(withRange),
    slugs.length > 0 ? inArray(collections.slug, [...slugs]) : undefined,
  );
}

/**
 * Filter to the collections a search matches, as parseObjektSearch() read it.
 */
export function withSearch(match: SearchMatch) {
  switch (match.kind) {
    case "all":
      return [];
    case "ranges":
      return [withWantMatch(match.ranges, [])];
    case "none":
      return [sql`false`];
  }
}

/**
 * Filter rows to the collections `conditions` cover, by the `collectionId` column they hold,
 * without joining the collections.
 * `is true` keeps the subquery a hashed filter, probed once per row in whatever order the scan
 * runs.
 * Left as a plain IN it becomes a join, which the planner orders around a guess at how many
 * collections match and gets badly wrong for a large account.
 */
export function withCollectionsMatching(
  conditions: (SQL | undefined)[],
  collectionId: PgColumn = objekts.collectionId,
) {
  const matching = and(...conditions);
  return matching
    ? [
        sql`(${collectionId} in (${indexer
          .select({ id: collections.id })
          .from(collections)
          .where(matching)})) is true`,
      ]
    : [];
}

/**
 * Filter by transferable.
 */
export function withTransferable(transferable: boolean | null | undefined) {
  return transferable ? [eq(objekts.transferable, transferable)] : [];
}

/**
 * The spin account holds millions of objekts and is never emptied; cap spin
 * queries to the last month on the given timestamp column to avoid full scans.
 */
export function withSpinMonth(isSpin: boolean, column: PgColumn) {
  return isSpin ? [gte(column, sql`now() - interval '1 month'`)] : [];
}
