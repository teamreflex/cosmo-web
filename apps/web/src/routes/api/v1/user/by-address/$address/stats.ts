import { $fetchArtistStatsByAddress } from "@/lib/functions/progress";
import { verifyRequestApiKey } from "@/lib/server/api-key.server";
import { methodNotAllowed } from "@/lib/server/public-api.server";
import { cosmoAddressSchema } from "@/lib/universal/schema/cosmo";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/user/by-address/$address/stats")({
  server: {
    handlers: {
      /**
       * Endpoint for getting stats about objekts owned by an address
       */
      GET: async ({ request, params }) => {
        if (!(await verifyRequestApiKey(request))) {
          return Response.json({ error: "invalid authorization" }, { status: 401 });
        }

        const parsed = cosmoAddressSchema.safeParse(params);
        if (!parsed.success) {
          return Response.json(
            { error: "validation error", details: parsed.error.issues },
            { status: 422 },
          );
        }

        const stats = await $fetchArtistStatsByAddress({ data: parsed.data });

        return Response.json(stats);
      },
      ANY: methodNotAllowed("GET, HEAD"),
    },
  },
});
