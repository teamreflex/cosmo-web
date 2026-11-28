import { getCosmoLinks } from "@/lib/server/cosmo-accounts.server";
import { db } from "@/lib/server/db";
import { indexer } from "@/lib/server/db/indexer";
import { cosmoMiddleware } from "@/lib/server/middlewares";
import {
  type NonTransferableReason,
  nonTransferableReason,
} from "@/lib/universal/objekt-conversion";
import { MAX_OBJEKT_SELECTIONS } from "@/lib/universal/schema/objekt-list";
import { collections, objekts } from "@apollo/database/indexer/schema";
import { lockedObjekts } from "@apollo/database/web/schema";
import { addr } from "@apollo/util";
import { createServerFn } from "@tanstack/react-start";
import { and, eq, inArray } from "drizzle-orm";
import * as z from "zod";

export type OwnedSerial = {
  tokenId: string;
  serial: number;
  transferable: boolean;
  locked: boolean;
  nonTransferableReason: NonTransferableReason | undefined;
};

/**
 * Fetch every objekt of the given indexer collection UUIDs owned by any of
 * the authenticated user's COSMO accounts, grouped by collection id, plus
 * per-token transferable + locked status and derived non-transferable reason
 * for the picker UI. A have or sale list takes a serial from any of them,
 * and the picker opens off a profile, from the objekt index. Collections the
 * user owns no copies of map to an empty array.
 */
export const $fetchOwnedSerials = createServerFn({ method: "GET" })
  .validator(
    z.object({
      collectionIds: z.array(z.uuid()).min(1).max(MAX_OBJEKT_SELECTIONS),
    }),
  )
  .middleware([cosmoMiddleware])
  .handler(
    async ({ data, context }): Promise<Record<string, OwnedSerial[]>> => {
      const addresses = (await getCosmoLinks(db, context.session.user.id)).map(
        (link) => addr(link.address),
      );
      const owned = await indexer
        .select({
          tokenId: objekts.id,
          owner: objekts.owner,
          serial: objekts.serial,
          transferable: objekts.transferable,
          collectionId: objekts.collectionId,
          className: collections.class,
        })
        .from(objekts)
        .innerJoin(collections, eq(objekts.collectionId, collections.id))
        .where(
          and(
            inArray(objekts.owner, addresses),
            inArray(objekts.collectionId, data.collectionIds),
          ),
        );

      const result: Record<string, OwnedSerial[]> = {};
      for (const collectionId of data.collectionIds) {
        result[collectionId] = [];
      }

      if (owned.length === 0) return result;

      const tokenNumbers = owned.map((o) => Number(o.tokenId));
      const locks = await db
        .select({
          address: lockedObjekts.address,
          tokenId: lockedObjekts.tokenId,
        })
        .from(lockedObjekts)
        .where(
          and(
            inArray(lockedObjekts.address, addresses),
            inArray(lockedObjekts.tokenId, tokenNumbers),
            eq(lockedObjekts.locked, true),
          ),
        );

      // a lock counts at the account that owns the token, not one it left
      const lockedSet = new Set(
        locks.map((l) => `${addr(l.address)}:${l.tokenId}`),
      );

      for (const o of owned) {
        result[o.collectionId]?.push({
          tokenId: o.tokenId,
          serial: o.serial,
          transferable: o.transferable,
          locked: lockedSet.has(`${o.owner}:${o.tokenId}`),
          nonTransferableReason: nonTransferableReason(
            o.className,
            o.transferable,
          ),
        });
      }

      for (const serials of Object.values(result)) {
        serials.sort((a, b) => a.serial - b.serial);
      }

      return result;
    },
  );
