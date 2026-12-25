import { verifyRequestApiKey } from "@/lib/server/api-key.server";
import {
  type ApiCompareResult,
  artistSchema,
  fetchUserObjekts,
  memberFilterSchema,
  methodNotAllowed,
  resolveUser,
} from "@/lib/server/public-api.server";
import { createFileRoute } from "@tanstack/react-router";
import * as z from "zod";

const schema = z.object({
  artist: artistSchema,
  user1: z.string().min(1),
  user2: z.string().min(1),
  member: memberFilterSchema,
});

export const Route = createFileRoute("/api/v1/user/compare")({
  server: {
    handlers: {
      /**
       * Compare two users' collections (user1 full, user2 tradeable-only).
       */
      GET: async ({ request }) => {
        if (!(await verifyRequestApiKey(request))) {
          return Response.json({ error: "invalid authorization" }, { status: 401 });
        }

        const parsed = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
        if (!parsed.success) {
          return Response.json(
            { error: "validation error", details: parsed.error.issues },
            { status: 422 },
          );
        }

        const { artist, member } = parsed.data;

        const first = await resolveUser(parsed.data.user1);
        if (!first) {
          return Response.json({ error: "user1 not found" }, { status: 404 });
        }
        const second = await resolveUser(parsed.data.user2);
        if (!second) {
          return Response.json({ error: "user2 not found" }, { status: 404 });
        }

        return Response.json({
          user1: {
            nickname: first.nickname,
            objekts: await fetchUserObjekts(first.address, {
              artist,
              member,
              transferableOnly: false,
            }),
          },
          user2: {
            nickname: second.nickname,
            objekts: await fetchUserObjekts(second.address, {
              artist,
              member,
              transferableOnly: true,
            }),
          },
        } satisfies ApiCompareResult);
      },
      ANY: methodNotAllowed("GET, HEAD"),
    },
  },
});
