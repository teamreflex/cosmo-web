import { db } from "@/lib/server/db";
import type { ObjektCollectionData, PriceStats } from "@/lib/universal/objekts";

/**
 * Fetch the precomputed market price stats for a collection, by the collection's slug.
 */
export async function fetchPriceStats(
  slug: string,
): Promise<PriceStats | null> {
  const row = await db.query.collectionPriceStats.findFirst({
    where: { collectionId: slug },
    columns: {
      medianPriceUsd: true,
      listingCount: true,
      minPriceUsd: true,
      maxPriceUsd: true,
      updatedAt: true,
    },
  });

  if (!row) return null;

  return {
    medianPriceUsd: row.medianPriceUsd,
    listingCount: row.listingCount,
    minPriceUsd: row.minPriceUsd,
    maxPriceUsd: row.maxPriceUsd,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Fetch the event that includes a collection, by the collection's slug.
 */
export async function fetchCollectionEvent(
  slug: string,
): Promise<ObjektCollectionData | undefined> {
  return await db.query.collectionData.findFirst({
    where: { collectionId: slug },
    columns: {
      id: true,
      collectionId: true,
      description: true,
    },
    with: {
      event: {
        columns: {
          id: true,
          slug: true,
          name: true,
          eventType: true,
          twitterUrl: true,
          description: true,
        },
        with: {
          era: {
            columns: {
              id: true,
              slug: true,
              name: true,
              spotifyAlbumArt: true,
              imageUrl: true,
            },
          },
        },
      },
    },
  });
}
