import { remember } from "@/lib/server/cache.server";
import { indexer } from "@/lib/server/db/indexer";
import { withCollectionsMatching } from "@/lib/server/objekts/filters.server";
import type {
  GridCatalogRow,
  GridMemberRef,
  GridOwnedRow,
  GridOwnedToken,
} from "@/lib/universal/grid";
import { sourceClassFor } from "@/lib/universal/grid";
import { Objekt } from "@/lib/universal/objekt-conversion";
import type { ValidArtist } from "@apollo/cosmo/types/common";
import { collections, members, objekts } from "@apollo/database/indexer/schema";
import { and, eq, inArray, sql } from "drizzle-orm";

/**
 * The collection classes the grid ledger consumes for the given artist.
 * tripleS Unit collections are a different mechanic and never fetched.
 */
function gridClasses(artist: ValidArtist) {
  return artist === "idntt"
    ? ["Basic", "Special", "Unit"]
    : ["First", "Special"];
}

/**
 * Fetch the grid-relevant collection catalog for an artist.
 * User-independent, so cached for an hour.
 */
export async function fetchGridCatalog(
  artist: ValidArtist,
): Promise<GridCatalogRow[]> {
  return remember(`grid-catalog:v3:${artist}`, 60 * 60, () =>
    indexer
      .select({
        season: collections.season,
        member: collections.member,
        class: collections.class,
        collectionNo: collections.collectionNo,
        slug: collections.slug,
        frontImage: collections.frontImage,
        frontImageVersion: collections.frontImageVersion,
      })
      .from(collections)
      .where(
        and(
          eq(collections.artist, artist.toLowerCase()),
          inArray(collections.class, gridClasses(artist)),
        ),
      ),
  );
}

// one member, or one of their seasons, which narrows a read to what the page shows
type GridScope = { member: string; season?: string };

function inScope(scope: GridScope | undefined) {
  return scope === undefined
    ? undefined
    : and(
        eq(collections.member, scope.member),
        scope.season === undefined
          ? undefined
          : eq(collections.season, scope.season),
      );
}

/**
 * Fetch per-collection ownership counts of grid-relevant objekts, split by transferability: all
 * of the artist's, which the overview counts, one member's, or one of their seasons.
 */
export async function fetchOwnedGridCounts(
  address: string,
  artist: ValidArtist,
  scope?: GridScope,
): Promise<GridOwnedRow[]> {
  /**
   * The owner's objekts are counted before they meet their collections, so the read stays inside
   * the owner's part of the index. Joined first, the planner starts from the scope's collections
   * and probes objekt once for each, a page read apiece.
   */
  const owned = indexer
    .select({
      collectionId: sql<string>`${objekts.collectionId}`.as("collection_id"),
      transferable: objekts.transferable,
      count: sql<number>`count(*)::int`.as("count"),
    })
    .from(objekts)
    .where(
      and(
        eq(objekts.owner, address.toLowerCase()),
        ...withCollectionsMatching([
          eq(collections.artist, artist.toLowerCase()),
          inArray(collections.class, gridClasses(artist)),
          inScope(scope),
        ]),
      ),
    )
    .groupBy(objekts.collectionId, objekts.transferable)
    .as("owned");

  return indexer
    .select({
      season: collections.season,
      member: collections.member,
      class: collections.class,
      collectionNo: collections.collectionNo,
      transferable: owned.transferable,
      count: owned.count,
    })
    .from(owned)
    .innerJoin(collections, eq(collections.id, owned.collectionId))
    .comment({ fn: "fetchOwnedGridCounts" });
}

/**
 * Fetch the individual source-class tokens the address owns in one member's season, split by
 * transferability. Non-transferable copies feed the "include non-transferable" toggle;
 * transferable ones feed the "exclude locked" toggle and what a listing offers. Always scoped,
 * because a large account holds tens of thousands of them across an artist.
 */
export async function fetchGridSourceTokens(
  address: string,
  artist: ValidArtist,
  scope: Required<GridScope>,
): Promise<GridOwnedToken[]> {
  return indexer
    .select({
      season: collections.season,
      member: collections.member,
      collectionNo: collections.collectionNo,
      tokenId: objekts.id,
      serial: objekts.serial,
      transferable: objekts.transferable,
    })
    .from(objekts)
    .innerJoin(collections, eq(objekts.collectionId, collections.id))
    .where(
      and(
        eq(objekts.owner, address.toLowerCase()),
        eq(collections.artist, artist.toLowerCase()),
        eq(collections.class, sourceClassFor(artist)),
        inScope(scope),
      ),
    )
    .comment({ fn: "fetchGridSourceTokens" });
}

/**
 * Fetch the collections pooled into an edition's numbers, by slug, as a listing drafted from the
 * grid shows them on its cards.
 */
export async function fetchGridCollections(
  slugs: string[],
): Promise<Objekt.Collection[]> {
  const rows = await indexer
    .select()
    .from(collections)
    .where(inArray(collections.slug, slugs));
  return rows.map(Objekt.fromIndexer);
}

/**
 * Fetch the canonical member references for an artist (sort order and the
 * alias used in idntt unit pair strings). Cached alongside the catalog.
 */
export async function fetchGridMembers(
  artist: ValidArtist,
): Promise<GridMemberRef[]> {
  return remember(`grid-members:${artist}`, 60 * 60, () =>
    indexer
      .select({
        name: members.name,
        alias: members.alias,
        sortOrder: members.sortOrder,
      })
      .from(members)
      .where(eq(members.artistId, artist)),
  );
}
