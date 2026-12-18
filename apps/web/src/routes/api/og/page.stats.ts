import { cacheHeaders } from "@/lib/server/cache.server";
import {
  fetchStatsPageCard,
  renderStatsPageCard,
} from "@/lib/server/stats-page-card.server";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/og/page/stats")({
  server: {
    handlers: {
      /**
       * OpenGraph image for the stats page, shown when its link is shared. Its all-time figures
       * barely move within a day, so it is cached for 12 hours.
       */
      GET: async () => {
        const image = await renderStatsPageCard(await fetchStatsPageCard());
        return new Response(image, {
          headers: {
            "Content-Type": "image/jpeg",
            ...cacheHeaders({ cdn: 60 * 60 * 12, browser: 60 * 5 }),
          },
        });
      },
    },
  },
});
