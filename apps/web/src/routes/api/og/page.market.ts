import { cacheHeaders } from "@/lib/server/cache.server";
import {
  fetchMarketPageCard,
  renderMarketPageCard,
} from "@/lib/server/market-page-card.server";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/og/page/market")({
  server: {
    handlers: {
      /**
       * OpenGraph image for the market, shown when a link to its feed or collections is shared.
       * Its trades are fixed, so it is cached for 24 hours.
       */
      GET: async () => {
        const image = await renderMarketPageCard(await fetchMarketPageCard());
        return new Response(image, {
          headers: {
            "Content-Type": "image/jpeg",
            ...cacheHeaders({ cdn: 60 * 60 * 24, browser: 60 * 60 }),
          },
        });
      },
    },
  },
});
