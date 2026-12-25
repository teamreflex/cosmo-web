import { verifyRequestApiKey } from "@/lib/server/api-key.server";
import {
  artistSchema,
  getProgress,
  methodNotAllowed,
  resolveUser,
} from "@/lib/server/public-api.server";
import { createFileRoute } from "@tanstack/react-router";
import * as z from "zod";

const schema = z.object({
  artist: artistSchema,
  user: z.string().min(1),
  member: z.string().min(1),
  season: z.string().min(1).nullable().default(null),
  class: z.string().min(1).nullable().default(null),
});

export const Route = createFileRoute("/api/v1/user/progress")({
  server: {
    handlers: {
      /**
       * Return the collections a user owns vs. the full catalog for a member.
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

        const { user, ...query } = parsed.data;

        const resolved = await resolveUser(user);
        if (!resolved) {
          return Response.json({ error: "user not found" }, { status: 404 });
        }

        return Response.json(await getProgress(resolved.address, query));
      },
      ANY: methodNotAllowed("GET, HEAD"),
    },
  },
});
