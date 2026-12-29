import { remember } from "@/lib/server/cache.server";
import { indexer } from "@/lib/server/db/indexer";
import type { ComoBalance, ComoDrop } from "@/lib/universal/como";
import { collections, objekts } from "@apollo/database/indexer/schema";
import { addr, Addresses, isAddress, isEqual } from "@apollo/util";
import { createServerFn } from "@tanstack/react-start";
import { and, eq, inArray, not, sql } from "drizzle-orm";
import * as z from "zod";
import { $fetchArtists } from "./artists";

/**
 * Fetch the COMO an address's Special & Premier objekts drop each month, by
 * artist and day.
 */
export const $fetchComoDrops = createServerFn({ method: "GET" })
  .validator(z.object({ address: z.string() }))
  .handler(async ({ data }): Promise<ComoDrop[]> => {
    // spin account doesn't accumulate como
    if (isEqual(data.address, Addresses.SPIN)) {
      return [];
    }

    const day = sql<number>`extract(day from ${objekts.mintedAt} at time zone 'utc')::int`;

    return await indexer
      .select({
        artistId: collections.artist,
        day,
        amount: sql<number>`
          sum(case when ${collections.class} = 'Special' then 1 else 2 end)::int
        `.mapWith(Number),
      })
      .from(objekts)
      .innerJoin(collections, eq(objekts.collectionId, collections.id))
      .where(
        and(
          eq(objekts.owner, data.address.toLowerCase()),
          inArray(collections.class, ["Special", "Premier"]),
          not(eq(collections.artist, "idntt")),
        ),
      )
      .groupBy(collections.artist, day)
      .comment({ fn: "fetchComoDrops" });
  });

/**
 * Fetch ERC20 token balances from the indexer database.
 * Cached for 15 minutes.
 */
export const $fetchTokenBalances = createServerFn({ method: "GET" })
  .validator(z.object({ address: z.string().refine(isAddress) }))
  .handler(async ({ data }): Promise<ComoBalance[]> => {
    const owner = addr(data.address);

    return remember(`como-balances:${owner}`, 60 * 15, async () => {
      const { artists } = await $fetchArtists();
      const balances = await indexer.query.comoBalances.findMany({
        where: { owner },
      });

      return Object.values(artists).map((artist) => {
        const balance = balances.find((b) => b.tokenId === artist.comoTokenId);

        return {
          id: artist.id,
          owner: data.address,
          amount: balance ? balance.amount : 0,
        };
      });
    });
  });
