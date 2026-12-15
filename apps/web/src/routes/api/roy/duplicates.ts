import {
  artistSchema,
  fetchUserObjekts,
  memberFilterSchema,
  resolveUser,
  type RoyObjektList,
} from "@/lib/server/3p/roy.server";
import { verifyRequestApiKey } from "@/lib/server/api-key.server";
import { createFileRoute } from "@tanstack/react-router";
import * as z from "zod";

const schema = z.object({
  artist: artistSchema,
  user: z.string().min(1),
  member: memberFilterSchema,
});

export const Route = createFileRoute("/api/roy/duplicates")({
  server: {
    handlers: {
      /**
       * List every objekt a user owns, including duplicates.
       */
      GET: async ({ request }) => {
        if (!(await verifyRequestApiKey(request))) {
          return Response.json(
            { error: "invalid authorization" },
            { status: 401 },
          );
        }

        const parsed = schema.safeParse(
          Object.fromEntries(new URL(request.url).searchParams),
        );
        if (!parsed.success) {
          return Response.json(
            { error: "validation error", details: parsed.error.issues },
            { status: 422 },
          );
        }

        const resolved = await resolveUser(parsed.data.user);
        if (!resolved) {
          return Response.json({ error: "user not found" }, { status: 404 });
        }

        return Response.json({
          nickname: resolved.nickname,
          objekts: await fetchUserObjekts(resolved.address, {
            artist: parsed.data.artist,
            member: parsed.data.member,
            transferableOnly: false,
          }),
        } satisfies RoyObjektList);
      },
    },
  },
});
