import { indexer } from "@/lib/server/db/indexer";
import { Objekt } from "@/lib/universal/objekt-conversion";
import type { userCollectionBackendSchema } from "@/lib/universal/parsers";
import { collectionSorts, profileSorts, supportedSort } from "@/lib/universal/sorts";
import { isMemberSort, isMintSort } from "@apollo/cosmo/types/common";
import {
  collectionOwners,
  collections,
  collectionStats,
  members,
  objekts,
} from "@apollo/database/indexer/schema";
import type { Collection, Objekt as ObjektRow } from "@apollo/database/indexer/types";
import { Addresses, isEqual } from "@apollo/util";
import { and, eq, getColumns, gt, lt, lte, type SQL, sql, type SQLWrapper } from "drizzle-orm";
import type * as z from "zod";
import { searchConditions } from "./filter-data.server";
import {
  type CollectionOrderSort,
  type CountSort,
  isCollectionOrderSort,
  isCountSort,
  mintOrder,
  withArtist,
  withClass,
  withCollections,
  withCollectionsMatching,
  withMember,
  withObjektSort,
  withOnlineType,
  withSeason,
  withSelectedArtists,
  withSpinMonth,
  withTransferable,
} from "./filters.server";
import { fetchReprintIds, withReprint, withVersion } from "./reprints.server";

/**
 * this is a complete shitshow because the @cosmo-spin account doesn't get emptied,
 * it just keeps growing (4.2m rows at the time of writing)
 *
 * spin gets no count, no search and no version filter, and we only look at the last month of
 * objekts it received.
 */

const PER_PAGE = 60;

export type OwnedObjektsInput = z.infer<typeof userCollectionBackendSchema>;

/**
 * One page of the owner's objekts under the collection `conditions`, the ones on the objekts
 * themselves (`onCopies`), and the request's search, transferable and version filters, with the
 * total on page 0.
 * `within` below is every condition on a collection, and `copyFilters` every one on an objekt,
 * which collection_owner can't answer.
 */
export async function fetchOwnedObjektsPage(
  data: OwnedObjektsInput,
  conditions: (SQL | undefined)[],
  onCopies: SQL[] = [],
) {
  const isSpin = isEqual(data.address, Addresses.SPIN);
  const owner = data.address.toLowerCase();
  const within = [...conditions, ...(isSpin ? [] : await searchConditions(data.search))];

  // the client only reads `total` from page 0, so skip the count elsewhere
  const copyFilters = [
    ...withTransferable(data.transferable),
    ...(isSpin ? [] : await withVersion(owner, data.version)),
    ...onCopies,
  ];
  const total = isSpin || data.page > 0 ? 0 : await fetchCount(owner, within, copyFilters);
  const results = await fetchObjekts(data, owner, isSpin, within, copyFilters);

  const hasNext = results.length === PER_PAGE;
  const nextStartAfter = hasNext ? data.page + 1 : undefined;

  const copies = results.map((row) => Objekt.fromRow(row.objekts, row.collections));
  const reprints = await fetchReprintIds(copies);

  return {
    total,
    hasNext,
    nextStartAfter,
    objekts: copies.map((copy) => withReprint(copy, reprints)),
  };
}

type QueryResult = {
  objekts: ObjektRow;
  collections: Collection;
};

/**
 * Fetch the objekts from the database.
 * A sort that keeps each collection's copies together ranks the owner's collections instead
 * (fetchRankedObjekts()).
 * For the rest, the inner subquery walks an owner index in sort order, so offset-skipped and
 * filter-rejected rows never touch the heap.
 * By arrival, idx_objekt_owner_received holds every objekt column and gives the page's rows whole.
 * By serial, idx_objekt_owner_serial gives their IDs, and the outer query joins the rows for them.
 */
async function fetchObjekts(
  data: OwnedObjektsInput,
  owner: string,
  isSpin: boolean,
  within: (SQL | undefined)[],
  copyFilters: SQL[],
): Promise<QueryResult[]> {
  /**
   * Serial sorts on the spin account cause catastrophic query plans (the planner walks the
   * serial index and filters millions of rows by received_at), and it isn't offered the
   * duplicate and mint sorts.
   * Only collection sorts apply there; anything else falls back to newest.
   */
  const sort = supportedSort(data.sort, isSpin ? collectionSorts : profileSorts);
  if (isCountSort(sort) || isCollectionOrderSort(sort)) {
    return await fetchRankedObjekts(data, owner, isSpin, sort, within, copyFilters);
  }

  const matching = and(
    eq(objekts.owner, owner),
    ...withCollectionsMatching(within),
    ...copyFilters,
    ...withSpinMonth(isSpin, objekts.receivedAt),
  );

  if (sort === "newest" || sort === "oldest") {
    const page = withObjektSort(indexer.select().from(objekts).where(matching).$dynamic(), sort)
      .limit(PER_PAGE)
      .offset(data.page * PER_PAGE)
      .as("page");

    return await withObjektSort(
      indexer
        .select({ objekts: getColumns(page), collections })
        .from(page)
        .innerJoin(collections, eq(collections.id, page.collectionId))
        .$dynamic(),
      sort,
      page,
    ).comment({ fn: "fetchObjektsBlockchain" });
  }

  const page = withObjektSort(
    indexer.select({ id: objekts.id }).from(objekts).where(matching).$dynamic(),
    sort,
  )
    .limit(PER_PAGE)
    .offset(data.page * PER_PAGE)
    .as("page");

  return await withObjektSort(
    indexer
      .select({ objekts, collections })
      .from(page)
      .innerJoin(objekts, eq(objekts.id, page.id))
      .innerJoin(collections, eq(collections.id, objekts.collectionId))
      .$dynamic(),
    sort,
  ).comment({ fn: "fetchObjektsBlockchain" });
}

/**
 * Fetch a page of objekts for sorts that keep each collection's copies together.
 * The owner's collections are ranked first, each with the position its first copy lands at.
 * Only the collections the page spans have their copies fetched, so a large account never
 * sorts every objekt it owns.
 */
async function fetchRankedObjekts(
  data: OwnedObjektsInput,
  owner: string,
  isSpin: boolean,
  sort: CountSort | CollectionOrderSort,
  within: (SQL | undefined)[],
  copyFilters: SQL[],
): Promise<QueryResult[]> {
  const start = data.page * PER_PAGE;
  const end = start + PER_PAGE;

  /**
   * collection_owner holds each collection's copies, but not how many of them are
   * transferable or reprints, so those filters count the objekts themselves.
   * So does spin, which has no rows there and lists only its last month.
   */
  const owned = indexer.$with("owned").as(
    copyFilters.length > 0 || isSpin
      ? indexer
          .select({
            collectionId: sql<string>`${objekts.collectionId}`.as("collection_id"),
            copies: sql<number>`count(*)::int`.as("copies"),
          })
          .from(objekts)
          .where(
            and(
              eq(objekts.owner, owner),
              ...withCollectionsMatching(within),
              ...copyFilters,
              ...withSpinMonth(isSpin, objekts.receivedAt),
            ),
          )
          .groupBy(objekts.collectionId)
      : indexer
          .select({
            collectionId: sql<string>`${collectionOwners.collectionId}`.as("collection_id"),
            copies: sql<number>`${collectionOwners.copies}`.as("copies"),
          })
          .from(collectionOwners)
          .where(
            and(
              eq(collectionOwners.owner, owner),
              ...withCollectionsMatching(within, collectionOwners.collectionId),
            ),
          ),
  );

  // grouping before the joins keeps them to one lookup per collection
  const rankKey = rankOrder(sort, owned.copies);
  let rankedQuery = indexer
    .select({
      collectionId: owned.collectionId,
      copies: owned.copies,
      offset:
        sql<number>`(sum(${owned.copies}) over (order by ${rankKey}, ${owned.collectionId} rows unbounded preceding) - ${owned.copies})::int`.as(
          "offset",
        ),
    })
    .from(owned)
    .$dynamic();
  if (isMintSort(sort)) {
    rankedQuery = rankedQuery.innerJoin(
      collectionStats,
      eq(collectionStats.collectionId, owned.collectionId),
    );
  }
  if (isCollectionOrderSort(sort)) {
    rankedQuery = rankedQuery.innerJoin(collections, eq(collections.id, owned.collectionId));
  }
  if (isMemberSort(sort)) {
    rankedQuery = rankedQuery.leftJoin(members, eq(members.name, collections.member));
  }
  const ranked = indexer.$with("ranked").as(rankedQuery);

  /**
   * The collections whose copies reach into the page.
   * A page holds PER_PAGE objekts, so it never spans more collections than that, and the limit
   * only tells the planner so.
   * Without it the copies below are costed for a ninth of the owner's collections, which is
   * enough to pick a full scan of collection for the final join.
   * The order keeps the limit from reaching into `ranked`, where it would favour a plan that
   * starts fast and probes every collection one by one.
   */
  const spanned = indexer.$with("spanned").as(
    indexer
      .select({
        collectionId: ranked.collectionId,
        offset: ranked.offset,
      })
      .from(ranked)
      .where(and(lt(ranked.offset, end), gt(sql`${ranked.offset} + ${ranked.copies}`, start)))
      .orderBy(ranked.offset)
      .limit(PER_PAGE),
  );

  // a collection's copies run by serial under a count sort, and by id otherwise
  const copyOrder = isCountSort(sort) ? sql`${objekts.serial}, ${objekts.id}` : sql`${objekts.id}`;

  /**
   * Spin holds thousands of old copies of a collection, so probing it one collection at a time
   * would read them all.
   * Its copies come from a second pass over its last month instead, kept to the spanned
   * collections by a hashed filter, which stays a filter on that pass where a join could turn
   * into those probes.
   */
  if (isSpin) {
    const spannedCte = sql.identifier("spanned");
    const monthCopies = indexer
      .select({
        id: objekts.id,
        position:
          sql<number>`((select s."offset" from ${spannedCte} s where s."collection_id" = "objekt"."collection_id") + row_number() over (partition by ${objekts.collectionId} order by ${copyOrder}))::int`.as(
            "position",
          ),
      })
      .from(objekts)
      .where(
        and(
          eq(objekts.owner, owner),
          sql`(${objekts.collectionId} in (select "collection_id" from ${spannedCte})) is true`,
          ...copyFilters,
          ...withSpinMonth(isSpin, objekts.receivedAt),
        ),
      )
      .as("copies");

    return await indexer
      .with(owned, ranked, spanned)
      .select({ objekts, collections })
      .from(monthCopies)
      .innerJoin(objekts, eq(objekts.id, monthCopies.id))
      .innerJoin(collections, eq(collections.id, objekts.collectionId))
      .where(and(gt(monthCopies.position, start), lte(monthCopies.position, end)))
      .orderBy(monthCopies.position)
      .comment({ fn: "fetchObjektsBlockchainRankedSpin" });
  }

  /**
   * Lateral, so each spanned collection probes the owner index on its own.
   * idx_objekt_owner_collection holds every objekt column, so the copies are read from it whole.
   */
  const copies = indexer
    .select({
      ...getColumns(objekts),
      position:
        sql<number>`(${spanned.offset} + row_number() over (order by ${copyOrder}))::int`.as(
          "position",
        ),
    })
    .from(objekts)
    .where(
      and(eq(objekts.owner, owner), eq(objekts.collectionId, spanned.collectionId), ...copyFilters),
    )
    .as("copies");

  return await indexer
    .with(owned, ranked, spanned)
    .select({ objekts: getColumns(copies), collections })
    .from(spanned)
    .crossJoinLateral(copies)
    .innerJoin(collections, eq(collections.id, copies.collectionId))
    .where(and(gt(copies.position, start), lte(copies.position, end)))
    .orderBy(copies.position)
    .comment({ fn: "fetchObjektsBlockchainRanked" });
}

/**
 * The order a sort ranks an owner's collections in, given the column holding how many copies
 * of each the owner has.
 */
function rankOrder(sort: CountSort | CollectionOrderSort, copies: SQLWrapper) {
  switch (sort) {
    case "duplicatesDesc":
      return sql`${copies} desc`;
    case "mintsAsc":
    case "mintsDesc":
      return mintOrder(sort);
    case "noAscending":
      return sql`${collections.collectionNo} asc`;
    case "noDescending":
      return sql`${collections.collectionNo} desc`;
    case "memberAsc":
      return sql`${members.sortOrder} asc nulls last, ${collections.createdAt} desc`;
    case "memberDesc":
      return sql`${members.sortOrder} desc nulls last, ${collections.createdAt} desc`;
  }
}

/**
 * Fetch the count of objekts from the database: the copies collection_owner holds, or the
 * objekts themselves when only some of a collection's copies count.
 */
async function fetchCount(
  owner: string,
  within: (SQL | undefined)[],
  copyFilters: SQL[],
): Promise<number> {
  const [results] =
    copyFilters.length > 0
      ? await indexer
          .select({ count: sql<number>`count(*)` })
          .from(objekts)
          .where(and(eq(objekts.owner, owner), ...withCollectionsMatching(within), ...copyFilters))
          .comment({ fn: "fetchObjektsCount" })
      : await indexer
          .select({
            count: sql<number>`coalesce(sum(${collectionOwners.copies}), 0)`,
          })
          .from(collectionOwners)
          .where(
            and(
              eq(collectionOwners.owner, owner),
              ...withCollectionsMatching(within, collectionOwners.collectionId),
            ),
          )
          .comment({ fn: "fetchObjektsCount" });

  return Number(results?.count ?? 0);
}

/**
 * Build collection filter conditions from input data.
 */
export function collectionFilters(data: OwnedObjektsInput) {
  return [
    ...withArtist(data.artist),
    ...withClass(data.class ?? []),
    ...withSeason(data.season ?? []),
    ...withOnlineType(data.on_offline ?? []),
    ...withMember(data.member),
    ...withCollections(data.collectionNo),
    ...withSelectedArtists(data.artists),
  ];
}
