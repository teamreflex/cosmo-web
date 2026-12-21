import { cacheHeaders } from "@/lib/server/cache.server";
import { indexer } from "@/lib/server/db/indexer";
import {
  fetchCollectionEvent,
  fetchPriceStats,
} from "@/lib/server/objekts/metadata.server";
import type { ObjektMetadata } from "@/lib/universal/objekts";
import { collections, collectionStats } from "@apollo/database/indexer/schema";
import { createFileRoute } from "@tanstack/react-router";
import { eq, sql } from "drizzle-orm";

export const Route = createFileRoute("/api/objekts/metadata/$slug/")({
  server: {
    handlers: {
      /**
       * API route for individual objekt dialogs.
       * Fetches metadata about a collection.
       */
      GET: async ({ params }) => {
        // one query per pool at a time: the indexer count beside the event read
        const [collection, data] = await Promise.all([
          fetchCollection(params.slug),
          fetchCollectionEvent(params.slug),
        ]);
        return Response.json(
          {
            total: collection.total,
            transferable: collection.transferable,
            percentage: collection.percentage,
            unobtainable: collection.unobtainable,
            data,
            priceStats: await fetchPriceStats(params.slug),
          } satisfies ObjektMetadata,
          {
            headers: cacheHeaders({
              cdn: 60 * 10, // 10 minutes
              tags: ["objekt", `metadata:${params.slug}`],
            }),
          },
        );
      },
    },
  },
});

/**
 * Fetch the number of copies of a collection, and how many of them are transferable.
 * A collection without objekts has no counts, which read as zero.
 */
async function fetchCollection(slug: string) {
  const result = await indexer
    .select({
      createdAt: collections.createdAt,
      unobtainable: collections.unobtainable,
      total: sql`coalesce(${collectionStats.objektCount}, 0)`.mapWith(Number),
      transferable:
        sql`coalesce(${collectionStats.transferableCount}, 0)`.mapWith(Number),
      percentage:
        sql`coalesce(round(100.0 * ${collectionStats.transferableCount} / ${collectionStats.objektCount}, 2), 0)`.mapWith(
          Number,
        ),
    })
    .from(collections)
    .leftJoin(collectionStats, eq(collectionStats.collectionId, collections.id))
    .where(eq(collections.slug, slug))
    .comment({ fn: "fetchCollectionMetadata" });

  const collection = result[0];
  if (!collection) {
    return {
      createdAt: new Date(),
      unobtainable: false,
      total: 0,
      transferable: 0,
      percentage: 0,
    };
  }

  return {
    ...collection,
    createdAt: new Date(collection.createdAt),
  };
}
