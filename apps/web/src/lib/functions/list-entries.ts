import { linkedOwners } from "@/lib/server/cosmo-accounts.server";
import { db } from "@/lib/server/db";
import { authenticatedMiddleware, cosmoMiddleware } from "@/lib/server/middlewares";
import {
  assertUserOwnsList,
  queueTradeNotifications,
  withOwnedTokenSlugs,
} from "@/lib/server/objekts/lists.server";
import { ExpectedError } from "@/lib/universal/errors/expected";
import {
  addObjektsToHaveListSchema,
  addObjektsToListSchema,
  addObjektsToSaleListSchema,
  addObjektsToWantListSchema,
  removeObjektFromListSchema,
  updateObjektListEntrySchema,
} from "@/lib/universal/schema/objekt-list";
import { objektListEntries } from "@apollo/database/web/schema";
import { createServerFn } from "@tanstack/react-start";
import { and, eq, inArray, sql } from "drizzle-orm";

/**
 * Add one or more collections to a regular list as collection-keyed entries.
 * Collections are not deduped, so the inserted count always matches the number
 * of distinct slugs supplied.
 */
export const $addObjektsToList = createServerFn({ method: "POST" })
  .validator(addObjektsToListSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    const list = await db.query.objektLists.findFirst({
      where: { id: data.objektListId, userId: context.session.session.userId },
      columns: { type: true },
    });

    if (!list) {
      throw new ExpectedError("list_no_access");
    }
    if (list.type !== "regular") {
      throw new ExpectedError("not_regular_list");
    }

    const slugs = [...new Set(data.slugs)];

    const inserted = await db
      .insert(objektListEntries)
      .values(
        slugs.map((slug) => ({
          objektListId: data.objektListId,
          collectionId: slug,
        })),
      )
      .returning();

    return { inserted: inserted.length };
  });

/**
 * Add one or more owned serials to a sale list, each keyed by tokenId with its
 * own price. Verifies ownership against the indexer so users can only list
 * objekts one of their linked accounts holds and that are currently
 * transferable. Serials already on the list are silently skipped via the
 * partial unique index.
 */
export const $addObjektsToSaleList = createServerFn({ method: "POST" })
  .validator(addObjektsToSaleListSchema)
  .middleware([cosmoMiddleware])
  .handler(async ({ data, context }) => {
    const userId = context.session.user.id;

    const entries = await withOwnedTokenSlugs(linkedOwners(context.cosmoLinks), data.entries);

    const verifiedAt = new Date().toISOString();

    return await db.transaction(async (tx) => {
      const list = await tx.query.objektLists.findFirst({
        where: { id: data.objektListId, userId },
        columns: { type: true },
      });

      if (!list) {
        throw new ExpectedError("list_no_access");
      }
      if (list.type !== "sale") {
        throw new ExpectedError("not_sale_list");
      }

      const inserted = await tx
        .insert(objektListEntries)
        .values(
          entries.map((entry) => ({
            objektListId: data.objektListId,
            collectionId: entry.slug,
            tokenId: entry.tokenId,
            quantity: 1,
            price: entry.price,
            verifiedAt,
          })),
        )
        .onConflictDoNothing()
        .returning();

      return { inserted: inserted.length };
    });
  });

/**
 * Add one or more serials one of the caller's linked accounts owns to a have
 * list. Each serial becomes its own entry row keyed by tokenId, so the drain
 * can delete on transfer with a single index lookup. Serials already on the
 * list are silently skipped via the partial unique index. If the list is
 * trade-active and discoverable, queues a notification fan-out for each
 * distinct collection that gained a serial.
 */
export const $addObjektsToHaveList = createServerFn({ method: "POST" })
  .validator(addObjektsToHaveListSchema)
  .middleware([cosmoMiddleware])
  .handler(async ({ data, context }) => {
    const userId = context.session.user.id;

    // verify ownership against the indexer first, at any of the caller's accounts
    const owned = await withOwnedTokenSlugs(linkedOwners(context.cosmoLinks), data.objekts);

    const verifiedAt = new Date().toISOString();

    const { inserted, slugs } = await db.transaction(async (tx) => {
      const list = await tx.query.objektLists.findFirst({
        where: { id: data.objektListId, userId },
        columns: { type: true, discoverable: true, linkedWantListId: true },
      });

      if (!list) {
        throw new ExpectedError("list_no_access");
      }
      if (list.type !== "have") {
        throw new ExpectedError("not_have_list");
      }

      const inserted = await tx
        .insert(objektListEntries)
        .values(
          owned.map((o) => ({
            objektListId: data.objektListId,
            collectionId: o.slug,
            tokenId: o.tokenId,
            quantity: 1,
            verifiedAt,
          })),
        )
        .onConflictDoNothing()
        .returning();

      // a trade-active list notifies once per distinct collection that actually gained a serial
      const slugs = new Set<string>();
      if (list.discoverable && list.linkedWantListId !== null) {
        for (const entry of inserted) {
          slugs.add(entry.collectionId);
        }
      }

      return { inserted: inserted.length, slugs };
    });

    if (slugs.size > 0) {
      await queueTradeNotifications({
        side: "have",
        sourceUserId: userId,
        sourceListId: data.objektListId,
        slugs: [...slugs],
      });
    }

    return { inserted };
  });

/**
 * Add one or more objekts to a want list. Skips ownership verification (you can
 * want anything). Existing collections stack by the requested quantity (default
 * one); new ones insert at it. Queues mutual-viability notifications when the
 * list is trade-active and discoverable.
 */
export const $addObjektsToWantList = createServerFn({ method: "POST" })
  .validator(addObjektsToWantListSchema)
  .middleware([cosmoMiddleware])
  .handler(async ({ data, context }) => {
    const userId = context.session.user.id;

    // selections are keyed by slug client-side, but guard against duplicates
    const objekts = [...new Map(data.objekts.map((o) => [o.slug, o])).values()];

    const notify = await db.transaction(async (tx) => {
      // assert ownership of the list and pull the linked list
      const parentList = await tx.query.objektLists.findFirst({
        where: { id: data.objektListId, userId },
        columns: { type: true, discoverable: true },
        with: {
          linkingHaveList: {
            where: { userId },
            columns: { id: true },
          },
        },
      });

      if (!parentList) {
        throw new ExpectedError("list_no_access");
      }
      if (parentList.type !== "want") {
        throw new ExpectedError("not_want_list");
      }

      const isTradeActive = parentList.linkingHaveList !== null;

      const existing = await tx.query.objektListEntries.findMany({
        where: {
          objektListId: data.objektListId,
          collectionId: { in: objekts.map((o) => o.slug) },
        },
        columns: { id: true, collectionId: true },
      });
      const existingSlugs = new Set(existing.map((e) => e.collectionId));

      // stack existing entries in bulk, grouped by the quantity being added
      const quantities = new Map(objekts.map((o) => [o.slug, o.quantity]));
      const byQuantity = new Map<number, string[]>();
      for (const entry of existing) {
        const quantity = quantities.get(entry.collectionId) ?? 1;
        const ids = byQuantity.get(quantity) ?? [];
        ids.push(entry.id);
        byQuantity.set(quantity, ids);
      }
      for (const [quantity, ids] of byQuantity) {
        await tx
          .update(objektListEntries)
          .set({ quantity: sql`${objektListEntries.quantity} + ${quantity}` })
          .where(inArray(objektListEntries.id, ids));
      }

      const fresh = objekts.filter((o) => !existingSlugs.has(o.slug));
      if (fresh.length > 0) {
        await tx.insert(objektListEntries).values(
          fresh.map((o) => ({
            objektListId: data.objektListId,
            collectionId: o.slug,
            quantity: o.quantity,
          })),
        );
      }

      return parentList.discoverable && isTradeActive;
    });

    if (notify) {
      await queueTradeNotifications({
        side: "want",
        sourceUserId: userId,
        sourceListId: data.objektListId,
        slugs: objekts.map((o) => o.slug),
      });
    }

    // want lists stack quantity, so every add counts toward the inserted total
    return { inserted: objekts.length };
  });

/**
 * Update an existing list entry. Token-keyed entries (pinned to a single
 * serial) can only change price; collection-keyed entries update both price
 * and quantity. The client signals which variant via `kind`, and the server
 * cross-checks against the stored `tokenId` to reject mismatches.
 */
export const $updateObjektListEntry = createServerFn({ method: "POST" })
  .validator(updateObjektListEntrySchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    await assertUserOwnsList(data.objektListId, context.session.session.userId);

    const entry = await db.query.objektListEntries.findFirst({
      where: {
        id: data.objektListEntryId,
        objektListId: data.objektListId,
      },
      columns: { tokenId: true },
    });
    if (!entry) {
      throw new ExpectedError("entry_not_found");
    }

    const isTokenKeyed = entry.tokenId !== null;
    if (isTokenKeyed !== (data.kind === "token")) {
      throw new ExpectedError("entry_kind_mismatch");
    }

    await db
      .update(objektListEntries)
      .set(
        data.kind === "collection"
          ? { price: data.price, quantity: data.quantity }
          : { price: data.price },
      )
      .where(
        and(
          eq(objektListEntries.id, data.objektListEntryId),
          eq(objektListEntries.objektListId, data.objektListId),
        ),
      );

    return true;
  });

/**
 * Remove an objekt from a list
 */
export const $removeObjektFromList = createServerFn({ method: "POST" })
  .validator(removeObjektFromListSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    await assertUserOwnsList(data.objektListId, context.session.session.userId);

    await db
      .delete(objektListEntries)
      .where(
        and(
          eq(objektListEntries.objektListId, data.objektListId),
          eq(objektListEntries.id, data.objektListEntryId),
        ),
      );

    return true;
  });
