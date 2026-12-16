import { remember } from "@/lib/server/cache.server";
import { indexer } from "@/lib/server/db/indexer";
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
import { and, count, eq, inArray } from "drizzle-orm";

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

/**
 * Fetch per-collection ownership counts of grid-relevant objekts, split by transferability.
 */
export async function fetchOwnedGridCounts(
  address: string,
  artist: ValidArtist,
): Promise<GridOwnedRow[]> {
  return indexer
    .select({
      season: collections.season,
      member: collections.member,
      class: collections.class,
      collectionNo: collections.collectionNo,
      transferable: objekts.transferable,
      count: count(),
    })
    .from(objekts)
    .innerJoin(collections, eq(objekts.collectionId, collections.id))
    .where(
      and(
        eq(objekts.owner, address.toLowerCase()),
        eq(collections.artist, artist.toLowerCase()),
        inArray(collections.class, gridClasses(artist)),
      ),
    )
    .groupBy(
      collections.season,
      collections.member,
      collections.class,
      collections.collectionNo,
      objekts.transferable,
    )
    .comment({ fn: "fetchOwnedGridCounts" });
}

/**
 * Fetch the individual source-class tokens owned by the address, split by
 * transferability. Non-transferable copies feed the "include non-transferable"
 * toggle; transferable ids feed the "exclude locked" toggle.
 */
export async function fetchGridSourceTokens(
  address: string,
  artist: ValidArtist,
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
