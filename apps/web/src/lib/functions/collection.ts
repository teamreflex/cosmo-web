import { clearTag } from "@/lib/server/cache.server";
import {
  requireLinkedAccount,
  requireLinkedAddress,
} from "@/lib/server/cosmo-accounts.server";
import { db } from "@/lib/server/db";
import { indexer } from "@/lib/server/db/indexer";
import { authenticatedMiddleware } from "@/lib/server/middlewares";
import { frontPinPosition } from "@/lib/server/pins.server";
import type { ProfilePin } from "@/lib/universal/binders";
import { ExpectedError } from "@/lib/universal/errors/expected";
import { Objekt } from "@/lib/universal/objekt-conversion";
import { cosmoAddressSchema } from "@/lib/universal/schema/cosmo";
import { lockedObjekts, pins } from "@apollo/database/web/schema";
import { addr } from "@apollo/util";
import { pinCacheKey } from "@apollo/util-server";
import { createServerFn } from "@tanstack/react-start";
import { and, eq, isNotNull, ne, sql } from "drizzle-orm";
import * as z from "zod";

/**
 * Toggle the lock on an objekt at one of the caller's accounts. A lock needs
 * the account to own the objekt; an unlock doesn't, so a lock left behind
 * by a transfer can always be removed.
 */
export const $toggleObjektLock = createServerFn({ method: "POST" })
  .validator(
    cosmoAddressSchema.extend({ tokenId: z.number(), lock: z.boolean() }),
  )
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    const address = await requireLinkedAddress(
      db,
      context.session.user.id,
      data.address,
    );

    // lock the objekt
    if (data.lock) {
      const objekt = await indexer.query.objekts.findFirst({
        where: { id: data.tokenId.toString(), owner: addr(address) },
        columns: { id: true },
      });
      if (objekt === undefined) {
        throw new ExpectedError("objekt_not_owned");
      }

      await db
        .insert(lockedObjekts)
        .values({
          address,
          tokenId: data.tokenId,
          locked: true,
        })
        .onConflictDoNothing();

      return true;
    }

    // unlock
    await db
      .delete(lockedObjekts)
      .where(
        and(
          eq(lockedObjekts.address, address),
          eq(lockedObjekts.tokenId, data.tokenId),
        ),
      );

    return true;
  });

/**
 * Pin an objekt to the profile of one of the caller's accounts, which owns it.
 */
export const $pinObjekt = createServerFn({ method: "POST" })
  .validator(
    cosmoAddressSchema.extend({
      tokenId: z.coerce.number(),
    }),
  )
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }): Promise<ProfilePin> => {
    const link = await requireLinkedAccount(
      db,
      context.session.user.id,
      data.address,
    );
    const objekt = await indexer.query.objekts.findFirst({
      where: {
        id: data.tokenId.toString(),
        owner: addr(link.address),
      },
      with: {
        collection: true,
      },
    });

    if (objekt === undefined) {
      throw new ExpectedError("objekt_not_owned");
    }

    // insert pin, placing it first to match the prepend behavior
    const [pin] = await db
      .insert(pins)
      .values({
        tokenId: data.tokenId,
        address: link.address,
        position: frontPinPosition(link.address),
      })
      .returning({ id: pins.id });

    if (pin === undefined) {
      throw new Error("Error pinning objekt");
    }

    await clearTag(pinCacheKey(link.username), pinCacheKey(link.address));
    return {
      kind: "objekt",
      pinId: pin.id,
      objekt: Objekt.fromRow(objekt, objekt.collection),
    };
  });

/**
 * Delete a pin from the profile of one of the caller's accounts.
 */
export const $unpinObjekt = createServerFn({ method: "POST" })
  .validator(
    cosmoAddressSchema.extend({
      tokenId: z.coerce.number(),
    }),
  )
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    const link = await requireLinkedAccount(
      db,
      context.session.user.id,
      data.address,
    );
    await db
      .delete(pins)
      .where(
        and(eq(pins.tokenId, data.tokenId), eq(pins.address, link.address)),
      );

    await clearTag(pinCacheKey(link.username), pinCacheKey(link.address));
    return true;
  });

/**
 * Move one pin next to another on the profile of one of the caller's
 * accounts, mirroring dnd-kit's active/over drop. The client sends only the
 * two pin ids, so objekt and binder pins reorder together; the server owns
 * the ordered list.
 */
export const $reorderPins = createServerFn({ method: "POST" })
  .validator(
    cosmoAddressSchema.extend({
      pinId: z.number().int(),
      overPinId: z.number().int(),
    }),
  )
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    const link = await requireLinkedAccount(
      db,
      context.session.user.id,
      data.address,
    );
    const updated = await db.transaction(async (tx) => {
      /**
       * A multi-row UPDATE locks in scan order, so two reorders in flight for
       * the same user could deadlock. Locking every pin of the address in id
       * order first serialises them, and the update then reads the committed order.
       */
      await tx
        .select({ id: pins.id })
        .from(pins)
        .where(eq(pins.address, link.address))
        .orderBy(pins.id)
        .for("no key update");

      // the user's pins numbered 1..n by current display order
      const ordered = tx.$with("ordered").as(
        tx
          .select({
            id: pins.id,
            idx: sql<number>`row_number() over (order by ${pins.position}, ${pins.id})`.as(
              "idx",
            ),
          })
          .from(pins)
          .where(eq(pins.address, link.address)),
      );

      /**
       * Where the dragged pin and its drop target currently sit; null if either isn't one of the user's pins.
       */
      const anchors = tx.$with("anchors").as(
        tx
          .select({
            fromIdx:
              sql<number>`max(${ordered.idx}) filter (where ${ordered.id} = ${data.pinId})`.as(
                "from_idx",
              ),
            toIdx:
              sql<number>`max(${ordered.idx}) filter (where ${ordered.id} = ${data.overPinId})`.as(
                "to_idx",
              ),
          })
          .from(ordered),
      );

      /**
       * Sort key for the new order: the dragged pin lands half a step past the
       * anchor (after it when moving down, before it when moving up, matching
       * arrayMove), everything else keeps its index. Empty when an anchor is
       * missing so the update below touches nothing.
       */
      const keyed = tx.$with("keyed").as(
        tx
          .select({
            id: ordered.id,
            sortKey: sql<number>`case
            when ${ordered.id} = ${data.pinId}
            then ${anchors.toIdx} + (case when ${anchors.toIdx} > ${anchors.fromIdx} then 0.5 else -0.5 end)
            else ${ordered.idx}
          end`.as("sort_key"),
          })
          .from(ordered)
          .crossJoin(anchors)
          .where(and(isNotNull(anchors.fromIdx), isNotNull(anchors.toIdx))),
      );

      /**
       * Contiguous 0-based positions, which also heals the gaps and negative
       * values that pinning (prepend) and unpinning leave behind.
       */
      const renumbered = tx.$with("renumbered").as(
        tx
          .select({
            id: keyed.id,
            position:
              sql<number>`(row_number() over (order by ${keyed.sortKey}) - 1)::int`.as(
                "position",
              ),
          })
          .from(keyed),
      );

      // only rows whose position actually changes are written
      return await tx
        .with(ordered, anchors, keyed, renumbered)
        .update(pins)
        .set({ position: sql`${renumbered.position}` })
        .from(renumbered)
        .where(
          and(
            eq(pins.id, renumbered.id),
            ne(pins.position, renumbered.position),
          ),
        )
        .returning({ id: pins.id });
    });

    if (updated.length === 0) return false;

    await clearTag(pinCacheKey(link.username), pinCacheKey(link.address));
    return true;
  });
