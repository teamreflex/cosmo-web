import { verifyRequestApiKey } from "@/lib/server/api-key.server";
import {
  artistSchema,
  getProfile,
  methodNotAllowed,
  resolveUser,
} from "@/lib/server/public-api.server";
import { createFileRoute } from "@tanstack/react-router";
import * as z from "zod";

const schema = z.object({
  artist: artistSchema,
  user: z.string().min(1),
});

export const Route = createFileRoute("/api/v1/user/profile")({
  server: {
    handlers: {
      /**
       * Return aggregated profile stats for a user. Cached for 15 minutes.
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

        const resolved = await resolveUser(parsed.data.user);
        if (!resolved) {
          return Response.json({ error: "user not found" }, { status: 404 });
        }

        return Response.json(await getProfile(resolved, parsed.data.artist));
      },
      ANY: methodNotAllowed("GET, HEAD"),
    },
  },
});
