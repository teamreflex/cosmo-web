import { $fetchComoDrops } from "@/lib/functions/como";
import { verifyRequestApiKey } from "@/lib/server/api-key.server";
import { methodNotAllowed } from "@/lib/server/public-api.server";
import { buildCalendar } from "@/lib/universal/como";
import { calendarParamsSchema } from "@/lib/universal/schema/como";
import { cosmoAddressSchema } from "@/lib/universal/schema/cosmo";
import { createFileRoute } from "@tanstack/react-router";

const schema = cosmoAddressSchema.and(calendarParamsSchema);

export const Route = createFileRoute("/api/v1/user/by-address/$address/como")({
  server: {
    handlers: {
      /**
       * Endpoint for getting the COMO calendar for a given address.
       */
      GET: async ({ request, params }) => {
        if (!(await verifyRequestApiKey(request))) {
          return Response.json({ error: "invalid authorization" }, { status: 401 });
        }

        const { searchParams } = new URL(request.url);
        const parsed = schema.safeParse({
          address: params.address,
          now: searchParams.get("now") || undefined,
          tz: searchParams.get("tz") || undefined,
        });
        if (!parsed.success) {
          return Response.json(
            { error: "validation error", details: parsed.error.issues },
            { status: 422 },
          );
        }

        const { address, now, tz } = parsed.data;

        const drops = await $fetchComoDrops({ data: { address } });
        return Response.json(buildCalendar(now, drops, tz));
      },
      ANY: methodNotAllowed("GET, HEAD"),
    },
  },
});
