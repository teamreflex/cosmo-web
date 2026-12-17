import { cacheHeaders } from "@/lib/server/cache.server";
import {
  fetchProgressCard,
  renderProgressCard,
} from "@/lib/server/progress-card.server";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/og/progress/$identifier")({
  server: {
    handlers: {
      /**
       * OpenGraph image for a profile's progress, of one member with `?member=`, shown when its
       * link is shared. Cached for 1 hour, as people share progress right after it changes (5
       * minutes for 404).
       */
      GET: async ({ params, request }) => {
        const card = await fetchProgressCard(
          params.identifier,
          new URL(request.url).searchParams.get("member"),
          request.signal,
        );
        if (card === undefined) {
          return new Response("Progress not found", {
            status: 404,
            headers: cacheHeaders({ cdn: 60 * 5 }),
          });
        }

        const image = await renderProgressCard(card);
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
