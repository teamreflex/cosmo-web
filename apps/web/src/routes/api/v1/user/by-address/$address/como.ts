import { $fetchObjektsWithComo } from "@/lib/functions/como";
import { verifyRequestApiKey } from "@/lib/server/api-key.server";
import { buildCalendar } from "@/lib/universal/como";
import { calendarParamsSchema } from "@/lib/universal/schema/como";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/user/by-address/$address/como")({
  server: {
    handlers: {
      /**
       * Endpoint for getting the COMO calendar for a given address.
       */
      GET: async ({ request, params }) => {
        if (!(await verifyRequestApiKey(request))) {
          return Response.json(
            { error: "invalid authorization" },
            { status: 401 },
          );
        }

        const { searchParams } = new URL(request.url);
        const parsed = calendarParamsSchema.safeParse({
          now: searchParams.get("now") || undefined,
          tz: searchParams.get("tz") || undefined,
        });
        if (!parsed.success) {
          return Response.json(
            { error: "validation error", details: parsed.error.issues },
            { status: 422 },
          );
        }

        const objekts = await $fetchObjektsWithComo({
          data: { address: params.address },
        });
        return Response.json(
          buildCalendar(parsed.data.now, objekts, parsed.data.tz),
        );
      },
    },
  },
});
