import { toPublicUser } from "@/lib/server/auth.server";
import { db } from "@/lib/server/db";
import { fetchLatestFxRates } from "@/lib/server/objekts/fx.server";
import { fetchSerials } from "@/lib/server/objekts/serials.server";
import type { CollectionListing } from "@/lib/universal/listings";
import { createServerFn } from "@tanstack/react-start";
import * as z from "zod";

/**
 * Every priced serial of a collection across all sale lists, with the price
 * normalised to USD via the latest FX rate and the seller shaped for display.
 * Unpriced entries are not offers and are left out, and so are sellers without
 * a linked COSMO account, since a listing names its seller by their COSMO
 * username.
 */
export const $fetchCollectionListings = createServerFn({ method: "GET" })
  .validator(z.object({ slug: z.string().max(36) }))
  .handler(async ({ data }): Promise<CollectionListing[]> => {
    const entries = await db.query.objektListEntries.findMany({
      where: {
        collectionId: data.slug,
        tokenId: { isNotNull: true },
        price: { isNotNull: true },
        objektList: { type: "sale" },
      },
      columns: { id: true, tokenId: true, price: true, createdAt: true },
      with: {
        objektList: {
          columns: { id: true, name: true, slug: true, currency: true },
          with: {
            user: {
              with: { cosmoAccount: { columns: { username: true } } },
            },
          },
        },
      },
    });

    const priced = entries.flatMap((entry) => {
      const list = entry.objektList;
      if (
        entry.tokenId === null ||
        entry.price === null ||
        list === null ||
        list.currency === null ||
        list.user.cosmoAccount === null
      ) {
        return [];
      }
      return [
        {
          id: entry.id,
          createdAt: entry.createdAt,
          tokenId: entry.tokenId,
          price: entry.price,
          currency: list.currency,
          list,
          sellerCosmo: list.user.cosmoAccount.username,
        },
      ];
    });

    const [rates, copies] = await Promise.all([
      fetchLatestFxRates([...new Set(priced.map((e) => e.currency))]),
      fetchSerials(priced.map((e) => e.tokenId)),
    ]);

    return priced.map((entry) => {
      const rate = rates.get(entry.currency);
      const copy = copies.get(entry.tokenId);
      const { cosmoAccount: _, ...user } = entry.list.user;
      return {
        entryId: entry.id,
        tokenId: entry.tokenId,
        serial: copy?.serial ?? null,
        isReprint: copy?.isReprint ?? false,
        price: entry.price,
        currency: entry.currency,
        priceUsd: rate === undefined ? null : entry.price * rate,
        listedAt: entry.createdAt.toISOString(),
        list: {
          id: entry.list.id,
          name: entry.list.name,
          slug: entry.list.slug,
        },
        seller: toPublicUser(user),
        sellerCosmo: entry.sellerCosmo,
      };
    });
  });
