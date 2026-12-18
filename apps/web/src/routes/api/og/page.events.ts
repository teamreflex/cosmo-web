import { cacheHeaders } from "@/lib/server/cache.server";
import {
  fetchEventsPageCard,
  renderEventsPageCard,
} from "@/lib/server/events-page-card.server";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/og/page/events")({
  server: {
    handlers: {
      /**
       * OpenGraph image for the events page, shown when its link is shared. Cached for an hour, so
       * an event that ends joins it soon after.
       */
      GET: async () => {
        const image = await renderEventsPageCard(await fetchEventsPageCard());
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
