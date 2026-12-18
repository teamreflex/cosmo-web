import { cacheHeaders } from "@/lib/server/cache.server";
import {
  fetchHomePageCard,
  renderHomePageCard,
} from "@/lib/server/home-page-card.server";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/og/page/home")({
  server: {
    handlers: {
      /**
       * OpenGraph image for the objekt index, shown when the site's root is shared. Cached for an
       * hour, so the newest objekts it shows follow new drops.
       */
      GET: async () => {
        const image = await renderHomePageCard(await fetchHomePageCard());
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
