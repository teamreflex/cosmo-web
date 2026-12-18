import { cacheHeaders } from "@/lib/server/cache.server";
import {
  fetchGravityPageCard,
  renderGravityPageCard,
} from "@/lib/server/gravity-page-card.server";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/og/page/gravity")({
  server: {
    handlers: {
      /**
       * OpenGraph image for the gravity page, shown when its link is shared. A gravity joins it
       * once it ends, a few times a week, so it is cached for 4 hours.
       */
      GET: async () => {
        const image = await renderGravityPageCard(await fetchGravityPageCard());
        return new Response(image, {
          headers: {
            "Content-Type": "image/jpeg",
            ...cacheHeaders({ cdn: 60 * 60 * 4, browser: 60 * 5 }),
          },
        });
      },
    },
  },
});
