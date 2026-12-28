import { indexer } from "@/lib/server/db/indexer";
import { Objekt } from "@/lib/universal/objekt-conversion";
import { GROUPS_PER_PAGE } from "@/lib/universal/objekts";
import type { userCollectionBackendSchema } from "@/lib/universal/parsers";
import { isMemberSort, isMintSort, type ValidSort } from "@apollo/cosmo/types/common";
import {
  collectionOwners,
  collections,
  collectionStats,
  members,
  objekts,
} from "@apollo/database/indexer/schema";
import { Addresses, isEqual } from "@apollo/util";
import { and, asc, desc, eq, inArray, max, type SQL, sql, type SQLWrapper } from "drizzle-orm";
import type * as z from "zod";
import { searchConditions } from "./filter-data.server";
import {
  isCollectionOrderSort,
  mintOrder,
  withArtist,
  withClass,
  withCollectionsMatching,
  withMember,
  withOnlineType,
  withSeason,
  withSelectedArtists,
  withTransferable,
} from "./filters.server";
import { fetchReprintIds, withVersion } from "./reprints.server";

type OwnedGroupsInput = z.infer<typeof userCollectionBackendSchema>;

/**
 * How many of an owner's newest objekts to read for each collection up to the end of the page.
 * At 20, nearly every large account fills its first page from them.
 */
const NEWEST_PER_GROUP = 20;

/**
 * The ids of the owner's collections that `within` covers.
 * Joining is safe here, unlike on an owner's objekts: collection_owner holds one row per
 * collection, and probing it for one stays inside the owner's part of the index.
 */
function heldCollections(owner: string, within: (SQL | undefined)[]) {
  const held = indexer
    .select({ collectionId: collectionOwners.collectionId })
    .from(collectionOwners)
    .where(and(eq(collectionOwners.owner, owner), ...within))
    .$dynamic();
  return within.length > 0
    ? held.innerJoin(collections, eq(collections.id, collectionOwners.collectionId))
    : held;
}

/**
 * Whether the filters are likely to leave out most of what an account holds.
 * An artist, class or online type usually covers a large share of it.
 */
function isNarrow(data: OwnedGroupsInput) {
  return Boolean(data.member?.length || data.season?.length || data.search);
}

/**
 * Fetches a page of the newest sort from the owner's newest objekts alone, so a large account
 * isn't read whole.
 * It reads every objekt received since a point in time, ties included, so the collections it
 * finds are the first of the full order, in that order.
 * Undefined when they stop short of the end of the page.
 */
async function fetchNewestPage(owner: string, within: (SQL | undefined)[], offset: number) {
  const held = indexer.$with("held").as(heldCollections(owner, within));
  // null for an account with fewer objekts than that, which is then read whole
  const since = indexer
    .select({ receivedAt: objekts.receivedAt })
    .from(objekts)
    .where(eq(objekts.owner, owner))
    .orderBy(desc(objekts.receivedAt))
    .limit(1)
    .offset((offset + GROUPS_PER_PAGE) * NEWEST_PER_GROUP);

  const page = await indexer
    .with(held)
    .select({
      collectionId: objekts.collectionId,
      totalCount: sql<number>`(select count(*)::int from ${held})`.mapWith(Number),
    })
    .from(objekts)
    .where(
      and(
        eq(objekts.owner, owner),
        sql`${objekts.receivedAt} >= coalesce((${since}), '-infinity')`,
        within.length > 0
          ? sql`(${objekts.collectionId} in (select ${held.collectionId} from ${held})) is true`
          : undefined,
      ),
    )
    .groupBy(objekts.collectionId)
    .orderBy(desc(max(objekts.receivedAt)), asc(objekts.collectionId))
    .limit(GROUPS_PER_PAGE)
    .offset(offset)
    .comment({ fn: "fetchNewestGroups" });

  const isWhole = page.length === GROUPS_PER_PAGE || offset + page.length === page[0]?.totalCount;
  return isWhole ? page : undefined;
}

/**
 * Fetches one page of collection ids in sort order, with the number of collections in all.
 * The owner's collections are gathered first, one row each, so the joins a sort needs run per
 * collection and never per objekt.
 * `copyFilters` holds the conditions on the objekts themselves.
 */
async function fetchCollectionPage(
  data: OwnedGroupsInput,
  address: string,
  sort: ValidSort,
  offset: number,
  copyFilters: SQL[],
) {
  const within = [
    ...withArtist(data.artist),
    ...withClass(data.class ?? []),
    ...withSeason(data.season ?? []),
    ...withOnlineType(data.on_offline ?? []),
    ...withMember(data.member),
    ...withSelectedArtists(data.artists),
    ...(await searchConditions(data.search)),
  ];

  if (sort === "newest" && copyFilters.length === 0 && !isNarrow(data)) {
    const newest = await fetchNewestPage(address, within, offset);
    if (newest) return newest;
  }

  // what a sort by an objekt column orders a collection by
  const objektKey =
    sort === "newest" || sort === "oldest"
      ? max(objekts.receivedAt)
      : sort === "serialAsc" || sort === "serialDesc"
        ? max(objekts.serial)
        : undefined;

  /**
   * collection_owner holds each collection's copies, but not which are transferable or
   * reprints, when they arrived or their serials, so those read the objekts.
   * A narrow filter lists the held collections it covers first, as an array to probe the owner
   * index with, so only their copies are read and not the whole account.
   */
  const owned = (
    copyFilters.length > 0 || objektKey
      ? indexer
          .select({
            collectionId: sql<string>`${objekts.collectionId}`.as("collection_id"),
            copies: sql<number>`count(*)::int`.as("copies"),
            objektKey: sql<unknown>`${objektKey ?? sql`null`}`.as("objekt_key"),
          })
          .from(objekts)
          .where(
            and(
              eq(objekts.owner, address),
              ...(isNarrow(data)
                ? [sql`${objekts.collectionId} = any(array(${heldCollections(address, within)}))`]
                : withCollectionsMatching(within)),
              ...copyFilters,
            ),
          )
          .groupBy(objekts.collectionId)
      : indexer
          .select({
            collectionId: sql<string>`${collectionOwners.collectionId}`.as("collection_id"),
            copies: sql<number>`${collectionOwners.copies}`.as("copies"),
            objektKey: sql<unknown>`null`.as("objekt_key"),
          })
          .from(collectionOwners)
          .where(
            and(
              eq(collectionOwners.owner, address),
              ...withCollectionsMatching(within, collectionOwners.collectionId),
            ),
          )
  ).as("owned");

  let query = indexer
    .select({
      collectionId: owned.collectionId,
      totalCount: sql<number>`count(*) over ()::int`.mapWith(Number).as("total_count"),
    })
    .from(owned)
    .$dynamic();
  if (isCollectionOrderSort(sort)) {
    query = query.innerJoin(collections, eq(collections.id, owned.collectionId));
  }
  if (isMemberSort(sort)) {
    query = query.leftJoin(members, eq(members.name, collections.member));
  }
  if (isMintSort(sort)) {
    query = query.innerJoin(collectionStats, eq(collectionStats.collectionId, owned.collectionId));
  }

  return await query
    .orderBy(groupOrder(sort, owned), asc(owned.collectionId))
    .limit(GROUPS_PER_PAGE)
    .offset(offset)
    .comment({ fn: "fetchBlockchainGroups" });
}

/**
 * The order a sort puts an owner's collections in.
 * A sort by an objekt column orders each collection by its newest arrival or highest serial.
 */
function groupOrder(sort: ValidSort, owned: { objektKey: SQLWrapper; copies: SQLWrapper }) {
  switch (sort) {
    case "newest":
    case "serialDesc":
      return sql`${owned.objektKey} desc`;
    case "oldest":
    case "serialAsc":
      return sql`${owned.objektKey} asc`;
    case "noAscending":
      return sql`${collections.collectionNo} asc`;
    case "noDescending":
      return sql`${collections.collectionNo} desc`;
    case "memberAsc":
      return sql`${members.sortOrder} asc nulls last`;
    case "memberDesc":
      return sql`${members.sortOrder} desc nulls last`;
    case "duplicatesDesc":
      return sql`${owned.copies} desc`;
    case "mintsAsc":
    case "mintsDesc":
      return mintOrder(sort);
  }
}

/**
 * One page of the owner's collections with the objekts they hold of each, and the number of
 * collections in all.
 */
export async function fetchOwnedGroupsPage(data: OwnedGroupsInput) {
  // query is too slow for the spin account
  if (isEqual(data.address, Addresses.SPIN)) {
    return { collectionCount: 0, collections: [] };
  }

  const offset = data.page * GROUPS_PER_PAGE;
  const sort = data.sort ?? "newest";
  const address = data.address.toLowerCase();

  const copyFilters = [
    ...withTransferable(data.transferable),
    ...(await withVersion(address, data.version)),
  ];

  const idsResult = await fetchCollectionPage(data, address, sort, offset, copyFilters);
  const totalCount = idsResult[0]?.totalCount ?? 0;

  if (idsResult.length === 0) {
    return { collectionCount: 0, collections: [] };
  }

  const collectionIds = idsResult.map((r) => r.collectionId);

  const collectionsResult = await indexer
    .select({
      id: collections.id,
      artist: collections.artist,
      member: collections.member,
      members: collections.members,
      season: collections.season,
      class: collections.class,
      collectionNo: collections.collectionNo,
      collectionId: collections.collectionId,
      frontImage: collections.frontImage,
      backImage: collections.backImage,
      frontImageVersion: collections.frontImageVersion,
      backImageVersion: collections.backImageVersion,
      backgroundColor: collections.backgroundColor,
      textColor: collections.textColor,
      bandImageUrl: collections.bandImageUrl,
      frontMedia: collections.frontMedia,
      hasAudio: collections.hasAudio,
    })
    .from(collections)
    .where(inArray(collections.id, collectionIds))
    .comment({ fn: "fetchBlockchainGroupCollections" });

  const objektsResult = await indexer
    .select({
      collectionId: objekts.collectionId,
      id: objekts.id,
      serial: objekts.serial,
      transferable: objekts.transferable,
      receivedAt: objekts.receivedAt,
    })
    .from(objekts)
    .where(
      and(eq(objekts.owner, address), inArray(objekts.collectionId, collectionIds), ...copyFilters),
    )
    .comment({ fn: "fetchBlockchainGroupObjekts" });

  const collectionsMap = new Map(collectionsResult.map((c) => [c.id, c]));

  const objektsByCollection = new Map<string, typeof objektsResult>();
  for (const obj of objektsResult) {
    const list = objektsByCollection.get(obj.collectionId) ?? [];
    list.push(obj);
    objektsByCollection.set(obj.collectionId, list);
  }

  // build the result in the page's sort order
  const resultCollections: Objekt.Group[] = [];
  for (const colId of collectionIds) {
    const col = collectionsMap.get(colId);
    if (!col) continue;

    resultCollections.push({
      collection: Objekt.fromIndexer(col),
      objekts: (objektsByCollection.get(colId) ?? []).map((obj) =>
        Objekt.tokenFromRow(obj, col.class),
      ),
    });
  }

  const reprints = await fetchReprintIds(
    resultCollections.flatMap(({ collection, objekts }) =>
      objekts.map((objekt) => ({ collection, objekt })),
    ),
  );

  return {
    collectionCount: totalCount,
    collections: resultCollections.map(({ collection, objekts }) => ({
      collection,
      objekts: objekts.map((objekt) => ({
        ...objekt,
        isReprint: reprints.has(objekt.tokenId),
      })),
    })),
  };
}
