import { $fetchComoDrops } from "@/lib/functions/como";
import { $fetchArtistStatsByAddress } from "@/lib/functions/progress";
import { verifyRequestApiKey } from "@/lib/server/api-key.server";
import { db } from "@/lib/server/db";
import { methodNotAllowed } from "@/lib/server/public-api.server";
import { buildCalendar } from "@/lib/universal/como";
import { calendarParamsSchema } from "@/lib/universal/schema/como";
import { cosmoAddressSchema } from "@/lib/universal/schema/cosmo";
import { createFileRoute } from "@tanstack/react-router";

const schema = cosmoAddressSchema.and(calendarParamsSchema);

export const Route = createFileRoute("/api/v1/user/by-address/$address/")({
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

        // one query per pool at a time: the web account beside the indexer calendar
        const [account, calendar] = await Promise.all([
          getCosmoAccount(address),
          getCalendar(address, now, tz),
        ]);
        return Response.json({
          account,
          calendar,
          stats: await $fetchArtistStatsByAddress({ data: { address } }),
        });
      },
      ANY: methodNotAllowed("GET, HEAD"),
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
  const drops = await $fetchComoDrops({
    data: { address },
  });
  return buildCalendar(date, drops, tz);
}
