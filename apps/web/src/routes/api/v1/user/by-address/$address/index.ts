import { $fetchObjektsWithComo } from "@/lib/functions/como";
import { $fetchArtistStatsByAddress } from "@/lib/functions/progress";
import { verifyRequestApiKey } from "@/lib/server/api-key.server";
import { db } from "@/lib/server/db";
import { buildCalendar } from "@/lib/universal/como";
import { calendarParamsSchema } from "@/lib/universal/schema/como";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/user/by-address/$address/")({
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

        // one query per pool at a time: the web account beside the indexer calendar
        const [account, calendar] = await Promise.all([
          getCosmoAccount(params.address),
          getCalendar(params.address, parsed.data.now, parsed.data.tz),
        ]);
        return Response.json({
          account,
          calendar,
          stats: await $fetchArtistStatsByAddress({
            data: { address: params.address },
          }),
        });
      },
    },
  },
});

/**
 * Get the cosmo account for a given address.
 */
async function getCosmoAccount(address: string) {
  return await db.query.cosmoAccounts.findFirst({
    where: { address },
    columns: { username: true, address: true, polygonAddress: true },
  });
}

/**
 * Get the COMO calendar for a given address.
 */
async function getCalendar(address: string, date: Date, tz: string) {
  const result = await $fetchObjektsWithComo({
    data: { address },
  });
  return buildCalendar(date, result, tz);
}
