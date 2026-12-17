import { cacheHeaders } from "@/lib/server/cache.server";
import { indexer } from "@/lib/server/db/indexer";
import {
  fetchCollectionEvent,
  fetchPriceStats,
} from "@/lib/server/objekts/metadata.server";
import type { ObjektMetadata } from "@/lib/universal/objekts";
import { collections, objekts } from "@apollo/database/indexer/schema";
import { addr, Addresses } from "@apollo/util";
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
 * Fetch the number of copies of a collection.
 */
async function fetchCollection(slug: string) {
  const result = await indexer
    .select({
      createdAt: collections.createdAt,
      unobtainable: collections.unobtainable,
      total: sql`COUNT(*)::int`.mapWith(Number),
      transferable: sql`COUNT(CASE WHEN transferable = true AND ${
        objekts.owner
      } != ${addr(Addresses.SPIN)} THEN 1 END)::int`.mapWith(Number),
      percentage: sql`
        ROUND(
          100.0 * COUNT(CASE WHEN transferable = true AND ${
            objekts.owner
          } != ${addr(Addresses.SPIN)} THEN 1 END) / COUNT(*),
          2
        )
      `.mapWith(Number),
    })
    .from(collections)
    .leftJoin(objekts, eq(collections.id, objekts.collectionId))
    .where(eq(collections.slug, slug))
    .groupBy(collections.id, collections.createdAt, collections.unobtainable)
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
