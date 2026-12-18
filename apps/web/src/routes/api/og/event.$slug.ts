import { cacheHeaders } from "@/lib/server/cache.server";
import {
  fetchEventCard,
  renderEventCard,
} from "@/lib/server/event-card.server";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/og/event/$slug")({
  server: {
    handlers: {
      /**
       * OpenGraph image for an event, shown when its link is shared.
       * Cached for 24 hours (5 minutes for 404).
       */
      GET: async ({ params }) => {
        const card = await fetchEventCard(params.slug);
        if (card === undefined) {
          return new Response("Event not found", {
            status: 404,
            headers: cacheHeaders({ cdn: 60 * 5 }),
          });
        }

        const image = await renderEventCard(card);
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
