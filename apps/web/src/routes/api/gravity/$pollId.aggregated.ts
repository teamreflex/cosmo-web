import { cacheHeaders } from "@/lib/server/cache.server";
import { db } from "@/lib/server/db";
import { fetchAggregatedGravityData } from "@/lib/server/gravity.server";
import { chainAt } from "@apollo/util";
import { createFileRoute } from "@tanstack/react-router";
import * as z from "zod";

const pollIdSchema = z.string().regex(/^\d+$/).transform(Number);

export const Route = createFileRoute("/api/gravity/$pollId/aggregated")({
  server: {
    handlers: {
      /**
       * API route that returns aggregated gravity vote data.
       * Returns chart data, top 50 votes, top 25 users, and final
       * per-candidate totals once every vote is revealed.
       */
      GET: async ({ params }) => {
        const parsed = pollIdSchema.safeParse(params.pollId);
        if (!parsed.success) {
          return Response.json({ error: "Invalid poll ID" }, { status: 422 });
        }
        const pollId = parsed.data;

        // fetch poll dates from database
        const poll = await db.query.gravityPolls.findFirst({
          where: { cosmoId: pollId },
          columns: {
            cosmoId: true,
            pollIdOnChain: true,
            startDate: true,
            endDate: true,
          },
          with: {
            gravity: {
              columns: {
                cosmoId: true,
                artist: true,
                endDate: true,
              },
            },
          },
        });
        if (!poll?.startDate || !poll?.endDate) {
          return Response.json({ error: "Poll not found" }, { status: 404 });
        }

        const result = await fetchAggregatedGravityData({
          cosmoId: poll.cosmoId,
          pollIdOnChain: poll.pollIdOnChain,
          startDate: poll.startDate,
          endDate: poll.endDate,
          gravity: poll.gravity,
        });

        /**
         * a poll's data can only change until its last vote is revealed, which no
         * scheduled date tells us. polygon data can never change again, so it caches
         * for longer.
         *
         * until then a short CDN cache lets concurrent viewers (each polling
         * every 30s) collapse into one vote aggregation per interval. browser
         * cache is disabled so a client's own 30s poll never hits its disk.
         */
        const headers =
          result.finalized !== null
            ? cacheHeaders({
                cdn:
                  chainAt(poll.gravity.endDate) === "polygon"
                    ? 60 * 60 * 24 * 30
                    : 60 * 60 * 24 * 7,
                tags: ["gravity", `gravity:${pollId}`],
              })
            : cacheHeaders({
                cdn: 15,
                browser: 0,
                tags: ["gravity", `gravity:${pollId}`],
              });

        return Response.json(result, {
          headers,
        });
      },
    },
  },
});
