import { cacheHeaders } from "@/lib/server/cache.server";
import {
  fetchGravityCard,
  renderGravityCard,
} from "@/lib/server/gravity-card.server";
import { createFileRoute } from "@tanstack/react-router";
import * as z from "zod";

/**
 * A gravity's COSMO id, which fits Postgres' integer.
 */
const gravityIdSchema = z.coerce.number().int().positive().max(2_147_483_647);

export const Route = createFileRoute("/api/og/gravity/$artist/$id")({
  server: {
    handlers: {
      /**
       * OpenGraph image for a gravity, of one round with `?poll=`, shown when its link is shared.
       * Final results never change, so they are cached for 24 hours. A card from before then is
       * cached for 5 minutes, so it turns to the results soon after they are final (5 minutes
       * for 404).
       */
      GET: async ({ params, request }) => {
        const id = gravityIdSchema.safeParse(params.id);
        const card = id.success
          ? await fetchGravityCard(
              params.artist,
              id.data,
              new URL(request.url).searchParams.get("poll"),
            )
          : undefined;
        if (card === undefined) {
          return new Response("Gravity not found", {
            status: 404,
            headers: cacheHeaders({ cdn: 60 * 5 }),
          });
        }

        const image = await renderGravityCard(card);
        return new Response(image, {
          headers: {
            "Content-Type": "image/jpeg",
            ...(card.state.kind === "results"
              ? cacheHeaders({ cdn: 60 * 60 * 24, browser: 60 * 60 })
              : cacheHeaders({ cdn: 60 * 5, browser: 60 })),
          },
        });
      },
    },
  },
});
