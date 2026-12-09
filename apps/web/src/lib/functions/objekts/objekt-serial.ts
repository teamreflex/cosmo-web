import { fetchKnownAddresses } from "@/lib/server/cosmo-accounts.server";
import { indexer } from "@/lib/server/db/indexer";
import type { SerialLookup, SerialTransfer } from "@/lib/universal/objekts";
import { objekts } from "@apollo/database/indexer/schema";
import { createServerFn } from "@tanstack/react-start";
import { and, eq, gt, lt, max, min, sql } from "drizzle-orm";
import * as z from "zod";

/**
 * Look up a serial in a collection: the objekt that has it, with its owner and transfer history
 * (known COSMO usernames resolved for each address), and the nearest serials on either side.
 * The neighbours come back even when the serial itself doesn't exist.
 */
export const $fetchObjektSerial = createServerFn({ method: "GET" })
  .validator(
    z.object({ slug: z.string(), serial: z.number().int().positive() }),
  )
  .handler(async ({ data }): Promise<SerialLookup> => {
    const collection = await indexer.query.collections.findFirst({
      where: { slug: data.slug },
      with: {
        objekts: {
          where: { serial: data.serial },
          with: { transfers: { orderBy: { timestamp: "desc" } } },
          limit: 1,
        },
      },
      columns: { slug: true },
      extras: {
        previous: (table) =>
          sql<number | null>`(${indexer
            .select({ serial: max(objekts.serial) })
            .from(objekts)
            .where(
              and(
                eq(objekts.collectionId, table.id),
                // objekts that were never numbered sit at serial 0
                gt(objekts.serial, 0),
                lt(objekts.serial, data.serial),
              ),
            )})`,
        next: (table) =>
          sql<number | null>`(${indexer
            .select({ serial: min(objekts.serial) })
            .from(objekts)
            .where(
              and(
                eq(objekts.collectionId, table.id),
                gt(objekts.serial, data.serial),
              ),
            )})`,
      },
    });

    if (!collection) return { objekt: null, previous: null, next: null };

    const { previous, next } = collection;
    const objekt = collection.objekts[0];
    if (!objekt) return { objekt: null, previous, next };

    const addresses = new Set<string>([objekt.owner]);
    for (const transfer of objekt.transfers) {
      addresses.add(transfer.from);
      addresses.add(transfer.to);
    }
    const addressMap = await fetchKnownAddresses(Array.from(addresses));

    const transfers: SerialTransfer[] = objekt.transfers.map((transfer) => ({
      ...transfer,
      fromUsername:
        addressMap.get(transfer.from.toLowerCase())?.username ?? null,
      toUsername: addressMap.get(transfer.to.toLowerCase())?.username ?? null,
    }));

    return {
      objekt: {
        username: addressMap.get(objekt.owner)?.username ?? null,
        avatar: addressMap.get(objekt.owner)?.avatar ?? null,
        address: objekt.owner,
        serial: objekt.serial,
        transfers,
      },
      previous,
      next,
    } satisfies SerialLookup;
  });
