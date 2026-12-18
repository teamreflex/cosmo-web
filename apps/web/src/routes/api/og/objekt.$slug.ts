import { cacheHeaders } from "@/lib/server/cache.server";
import {
  fetchObjektCard,
  renderObjektCard,
} from "@/lib/server/objekt-card.server";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/og/objekt/$slug")({
  server: {
    handlers: {
      /**
       * OpenGraph image for a collection, shown when an objekt link (`/?id=<slug>`) is shared.
       * Cached for 1 hour, as a collection's copies grow while it is on sale (5 minutes for 404).
       */
      GET: async ({ params }) => {
        const card = await fetchObjektCard(params.slug);
        if (card === undefined) {
          return new Response("Collection not found", {
            status: 404,
            headers: cacheHeaders({ cdn: 60 * 5 }),
          });
        }

        const image = await renderObjektCard(card);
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
