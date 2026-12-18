import { cacheHeaders } from "@/lib/server/cache.server";
import {
  fetchListingCard,
  renderListingCard,
} from "@/lib/server/listing-card.server";
import { sanitizeUuid } from "@/lib/universal/parsers";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/og/listing/$id")({
  server: {
    handlers: {
      /**
       * OpenGraph image for a market listing, shown when its link is shared. It takes the ids the
       * listing page takes, formatting pasted on the end from Discord included. Cached for 1 hour,
       * as a listing's terms can be edited (5 minutes for 404).
       */
      GET: async ({ params }) => {
        const id = sanitizeUuid(params.id);
        const card = id === null ? undefined : await fetchListingCard(id);
        if (card === undefined) {
          return new Response("Listing not found", {
            status: 404,
            headers: cacheHeaders({ cdn: 60 * 5 }),
          });
        }

        const image = await renderListingCard(card);
        return new Response(image, {
          headers: {
            "Content-Type": "image/jpeg",
            ...cacheHeaders({ cdn: 60 * 60, browser: 60 * 5 }),
          },
        });
      },
    },
  },
});
