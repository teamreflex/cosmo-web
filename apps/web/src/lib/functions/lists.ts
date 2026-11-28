import { toPublicUser } from "@/lib/server/auth.server";
import {
  getCosmoAddress,
  getCosmoLinks,
  requireLinkedAddress,
} from "@/lib/server/cosmo-accounts.server";
import { db } from "@/lib/server/db";
import { indexer } from "@/lib/server/db/indexer";
import {
  authenticatedMiddleware,
  cosmoMiddleware,
} from "@/lib/server/middlewares";
import {
  assertSupportedCurrency,
  fetchLatestFxRate,
} from "@/lib/server/objekts/fx.server";
import {
  assertUserOwnsList,
  queueTradeNotifications,
  tradePair,
  withOwnedTokenSlugs,
} from "@/lib/server/objekts/lists.server";
import { readOfferSerials } from "@/lib/server/trades/offer.server";
import { refuseTrade } from "@/lib/server/trades/trade.server";
import type { PublicUser } from "@/lib/universal/auth";
import { ExpectedError } from "@/lib/universal/errors/expected";
import type {
  CounterMatches,
  ListShelfItem,
  PartnerListMatch,
  PartnerMatchRow,
  TradePartner,
  TradePartnersResponse,
} from "@/lib/universal/lists";
import { Objekt } from "@/lib/universal/objekt-conversion";
import { sanitizeUuid } from "@/lib/universal/parsers";
import {
  addObjektsToHaveListSchema,
  addObjektsToListSchema,
  addObjektsToSaleListSchema,
  addObjektsToWantListSchema,
  createObjektListSchema,
  deleteObjektListSchema,
  findTradePartnersSchema,
  generateDiscordListSchema,
  removeObjektFromListSchema,
  updateObjektListEntrySchema,
  updateObjektListSchema,
} from "@/lib/universal/schema/objekt-list";
import {
  MAX_OFFER_SERIAL_SLUGS,
  offerSerialsInputSchema,
  tradeIdInputSchema,
} from "@/lib/universal/schema/trades";
import type { OfferSerials } from "@/lib/universal/trades";
import { createSlug } from "@/lib/utils";
import { isBanActive } from "@apollo/auth/guard";
import { collections, members } from "@apollo/database/indexer/schema";
import type { Collection } from "@apollo/database/indexer/types";
import { objektListEntries, objektLists } from "@apollo/database/web/schema";
import type { ObjektListEntry, TradeSide } from "@apollo/database/web/types";
import { tradeListingId } from "@apollo/trades/lifecycle";
import { isEqual } from "@apollo/util";
import { redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { and, eq, inArray, ne, sql, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import * as z from "zod";

/**
 * Fetch a single objekt list along with the latest USD FX rate for its
 * currency, so the client can convert its prices into the viewer's display
 * currency. Have and want lists also carry the list they're paired with for
 * trading.
 */
export const $fetchObjektList = createServerFn({ method: "GET" })
  .validator(
    z.union([
      z.object({ id: z.string() }),
      z.object({ userId: z.string(), slug: z.string() }),
    ]),
  )
  .handler(async ({ data }) => {
    const result = await db.query.objektLists.findFirst({
      where: data,
      with: {
        linkedWantList: { columns: { slug: true, type: true } },
        linkingHaveList: { columns: { slug: true, type: true } },
      },
    });
    if (!result) return null;

    // a have list points at its want list, a want list is pointed at by a have list
    const { linkedWantList, linkingHaveList, ...list } = result;

    const fxRateToUsd = list.currency
      ? await fetchLatestFxRate(list.currency)
      : null;

    return {
      ...list,
      fxRateToUsd,
      pairedList: linkedWantList ?? linkingHaveList,
    };
  });

/**
 * Fetch a user's lists for the profile shelf, each with images of its three
 * most recently added entries.
 */
export const $fetchListShelf = createServerFn({ method: "GET" })
  .validator(z.object({ userId: z.string() }))
  .handler(async ({ data }): Promise<ListShelfItem[]> => {
    const lists = await db.query.objektLists.findMany({
      where: { userId: data.userId },
      orderBy: { createdAt: "asc" },
      with: {
        entries: {
          columns: { collectionId: true },
          orderBy: { createdAt: "desc" },
          limit: 3,
        },
      },
    });

    const slugs = [
      ...new Set(lists.flatMap((l) => l.entries.map((e) => e.collectionId))),
    ];

    if (slugs.length === 0) {
      return lists.map(({ entries: _, ...list }) => ({
        ...list,
        previews: [],
      }));
    }

    const collections = await indexer.query.collections.findMany({
      where: { slug: { in: slugs } },
      columns: {
        slug: true,
        collectionId: true,
        frontImage: true,
        frontImageVersion: true,
      },
    });

    const bySlug = new Map(collections.map((c) => [c.slug, c]));
    return lists.map(({ entries, ...list }) => ({
      ...list,
      previews: entries.flatMap((entry) => {
        const collection = bySlug.get(entry.collectionId);
        return collection ? [collection] : [];
      }),
    }));
  });

/**
 * Fetch a single objekt list with the user, plus the latest USD FX rate for
 * the list's currency.
 */
export const $getObjektListWithUser = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string() }))
  .handler(async ({ data }) => {
    const sanitized = sanitizeUuid(data.id);
    if (!sanitized) {
      return null;
    }

    if (data.id !== sanitized) {
      throw redirect({ to: "/list/$id", params: { id: sanitized } });
    }

    const list = await db.query.objektLists.findFirst({
      where: { id: sanitized },
      with: {
        user: {
          with: {
            cosmoAccount: {
              columns: {
                username: true,
              },
            },
          },
        },
      },
    });
    if (!list) return null;

    const fxRateToUsd = list.currency
      ? await fetchLatestFxRate(list.currency)
      : null;

    const { user, ...listData } = list;
    const { cosmoAccount, ...userRow } = user;
    const owner = toPublicUser(userRow);

    return {
      ...listData,
      fxRateToUsd,
      user: owner,
      // an OAuth-only account has no username, and its provider name is only public beside its socials
      userDisplay:
        owner.username ?? (owner.showSocials ? userRow.name : undefined),
      cosmoUsername: cosmoAccount?.username,
    };
  });

/**
 * Create a new regular or sale objekt list. Have/want lists go through $createLiveList instead.
 */
export const $createObjektList = createServerFn({ method: "POST" })
  .validator(createObjektListSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    if (data.type !== "regular" && data.type !== "sale") {
      throw new Error("Use $createLiveList for have/want lists.");
    }
    if (data.type === "sale") {
      await assertSupportedCurrency(data.currency);
    }

    const slug = createSlug(data.name);

    const [result] = await db
      .insert(objektLists)
      .values({
        name: data.name,
        slug,
        currency: data.type === "sale" ? data.currency : null,
        description: data.description ?? null,
        type: data.type,
        userId: context.session.session.userId,
      })
      .onConflictDoNothing({
        target: [objektLists.userId, objektLists.slug],
      })
      .returning();

    // a missing row means the (user, slug) unique index suppressed the insert
    if (!result) {
      throw new ExpectedError("list_name_taken");
    }

    return result;
  });

/**
 * Create a have/want live list. Requires a linked COSMO account because the
 * drain and ownership-verification paths both rely on the user's links.
 * If `pairListId` is set, the new list is linked to the opposite-type list
 * within the same transaction.
 */
export const $createLiveList = createServerFn({ method: "POST" })
  .validator(createObjektListSchema)
  .middleware([cosmoMiddleware])
  .handler(async ({ data, context }) => {
    if (data.type !== "have" && data.type !== "want") {
      throw new Error("Use $createObjektList for regular/sale lists.");
    }

    const userId = context.session.user.id;
    const slug = createSlug(data.name);

    if (data.pairListId !== null) {
      const targetType = data.type === "have" ? "want" : "have";
      const target = await db.query.objektLists.findFirst({
        where: { id: data.pairListId, userId, type: targetType },
        columns: { id: true, linkedWantListId: true },
      });
      if (!target) {
        throw new ExpectedError(`not_${targetType}_list`);
      }

      if (data.type === "have") {
        const alreadyLinked = await db.query.objektLists.findFirst({
          where: { userId, type: "have", linkedWantListId: data.pairListId },
          columns: { id: true },
        });
        if (alreadyLinked) {
          throw new ExpectedError("want_list_already_linked");
        }
      } else if (target.linkedWantListId !== null) {
        throw new ExpectedError("have_list_already_linked");
      }
    }

    const result = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(objektLists)
        .values({
          name: data.name,
          slug,
          currency: null,
          description: data.description ?? null,
          type: data.type,
          discoverable: data.discoverable,
          linkedWantListId: data.type === "have" ? data.pairListId : null,
          userId,
        })
        .onConflictDoNothing({
          target: [objektLists.userId, objektLists.slug],
        })
        .returning();

      // a missing row means the (user, slug) unique index suppressed the insert
      if (!row) {
        throw new ExpectedError("list_name_taken");
      }

      if (data.type === "want" && data.pairListId !== null) {
        await tx
          .update(objektLists)
          .set({ linkedWantListId: row.id })
          .where(
            and(
              eq(objektLists.id, data.pairListId),
              eq(objektLists.userId, userId),
            ),
          );
      }

      return row;
    });

    return result;
  });

/**
 * Update a regular or sale objekt list. Type cannot change after creation;
 * have/want lists go through $updateLiveList.
 */
export const $updateObjektList = createServerFn({ method: "POST" })
  .validator(updateObjektListSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    if (data.type !== "regular" && data.type !== "sale") {
      throw new Error("Use $updateLiveList for have/want lists.");
    }

    const existingRow = await db.query.objektLists.findFirst({
      where: {
        id: data.id,
        userId: context.session.session.userId,
      },
      columns: { type: true, currency: true },
    });
    if (!existingRow) {
      throw new ExpectedError("list_not_found");
    }
    if (existingRow.type !== data.type) {
      throw new ExpectedError("list_type_locked");
    }
    // a list whose code lost its rate can still be renamed
    if (data.type === "sale" && data.currency !== existingRow.currency) {
      await assertSupportedCurrency(data.currency);
    }

    const slug = createSlug(data.name);

    const conflict = await db.query.objektLists.findFirst({
      where: {
        slug,
        userId: context.session.session.userId,
        id: { ne: data.id },
      },
    });
    if (conflict !== undefined) {
      throw new ExpectedError("list_name_taken");
    }

    const [result] = await db
      .update(objektLists)
      .set({
        name: data.name,
        slug,
        currency: data.type === "sale" ? data.currency : null,
        description: data.description ?? null,
      })
      .where(
        and(
          eq(objektLists.id, data.id),
          eq(objektLists.userId, context.session.session.userId),
        ),
      )
      .returning();

    if (!result) {
      throw new Error("Failed to update list");
    }

    const link = await getCosmoAddress(db, context.session.session.userId);
    if (link.kind === "linked") {
      throw redirect({
        to: "/@{$username}/list/$slug",
        params: { username: link.username, slug: result.slug },
      });
    }

    throw redirect({ to: `/list/$id`, params: { id: result.id } });
  });

/**
 * Update a have/want live list (name/description/discoverable/pair) in a single
 * transaction. Type cannot change after creation. For have lists the pair FK is
 * on the edited row; for want lists it lives on the linking have list, so the
 * transaction also touches that row.
 */
export const $updateLiveList = createServerFn({ method: "POST" })
  .validator(updateObjektListSchema)
  .middleware([cosmoMiddleware])
  .handler(async ({ data, context }) => {
    if (data.type !== "have" && data.type !== "want") {
      throw new Error("Use $updateObjektList for regular/sale lists.");
    }

    const userId = context.session.user.id;

    const existingRow = await db.query.objektLists.findFirst({
      where: { id: data.id, userId },
      columns: { type: true },
    });
    if (!existingRow) {
      throw new ExpectedError("list_not_found");
    }
    if (existingRow.type !== data.type) {
      throw new ExpectedError("list_type_locked");
    }

    const slug = createSlug(data.name);

    const conflict = await db.query.objektLists.findFirst({
      where: { slug, userId, id: { ne: data.id } },
    });
    if (conflict !== undefined) {
      throw new ExpectedError("list_name_taken");
    }

    if (data.pairListId !== null) {
      const targetType = data.type === "have" ? "want" : "have";
      const target = await db.query.objektLists.findFirst({
        where: { id: data.pairListId, userId, type: targetType },
        columns: { id: true, linkedWantListId: true },
      });
      if (!target) {
        throw new ExpectedError(`not_${targetType}_list`);
      }

      if (data.type === "have") {
        const alreadyLinked = await db.query.objektLists.findFirst({
          where: {
            userId,
            type: "have",
            linkedWantListId: data.pairListId,
            id: { ne: data.id },
          },
          columns: { id: true },
        });
        if (alreadyLinked) {
          throw new ExpectedError("want_list_already_linked");
        }
      } else if (
        target.linkedWantListId !== null &&
        target.linkedWantListId !== data.id
      ) {
        throw new ExpectedError("have_list_already_linked");
      }
    }

    const result = await db.transaction(async (tx) => {
      const baseUpdate = {
        name: data.name,
        slug,
        description: data.description ?? null,
        discoverable: data.discoverable,
      };

      const [row] = await tx
        .update(objektLists)
        .set(
          data.type === "have"
            ? { ...baseUpdate, linkedWantListId: data.pairListId }
            : baseUpdate,
        )
        .where(and(eq(objektLists.id, data.id), eq(objektLists.userId, userId)))
        .returning();

      if (!row) {
        throw new Error("Failed to update list");
      }

      if (data.type === "want") {
        const currentHave = await tx.query.objektLists.findFirst({
          where: { userId, type: "have", linkedWantListId: data.id },
          columns: { id: true },
        });
        const currentPairId = currentHave?.id ?? null;

        if (data.pairListId !== currentPairId) {
          if (currentHave) {
            await tx
              .update(objektLists)
              .set({ linkedWantListId: null })
              .where(eq(objektLists.id, currentHave.id));
          }
          if (data.pairListId !== null) {
            await tx
              .update(objektLists)
              .set({ linkedWantListId: data.id })
              .where(eq(objektLists.id, data.pairListId));
          }
        }
      }

      return row;
    });

    throw redirect({
      to: "/@{$username}/list/$slug",
      params: { username: context.cosmo.username, slug: result.slug },
    });
  });

/**
 * Delete an objekt list.
 */
export const $deleteObjektList = createServerFn({ method: "POST" })
  .validator(deleteObjektListSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    await db
      .delete(objektLists)
      .where(
        and(
          eq(objektLists.id, data.id),
          eq(objektLists.userId, context.session.session.userId),
        ),
      );

    throw redirect({ to: "/" });
  });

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

    const entries = await withOwnedTokenSlugs(
      (await getCosmoLinks(db, userId)).map((link) => link.address),
      data.entries,
    );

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
    const owned = await withOwnedTokenSlugs(
      (await getCosmoLinks(db, userId)).map((link) => link.address),
      data.objekts,
    );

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

/**
 * Find trade partners for a single live list. Surfaces only mutual matches:
 * the partner must hold something in this anchor (or want it, depending on
 * anchor type) AND must want something the current user already holds (or
 * holds something the current user wants). Anchor must be trade-active, and
 * a banned user is never a partner.
 */
export const $findTradePartnersForList = createServerFn({ method: "GET" })
  .validator(findTradePartnersSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }): Promise<TradePartnersResponse> => {
    const userId = context.session.session.userId;
    const anchor = await readAnchorPair(data.listId, userId);

    /**
     * Every other user's trade pair: a discoverable have list and the
     * discoverable want list it's paired with.
     */
    const h = alias(objektLists, "h");
    const w = alias(objektLists, "w");
    const theyHaveIWant = sharedCollections(h.id, anchor.wantListId);
    const iHaveTheyWant = sharedCollections(w.id, anchor.haveListId);
    // the anchor's side ranks the pairs and names the partner list shown
    const ranking = {
      want: { list: h, first: theyHaveIWant, second: iHaveTheyWant },
      have: { list: w, first: iHaveTheyWant, second: theyHaveIWant },
    }[anchor.type];

    const matches: PartnerMatchRow[] = await db
      .select({
        userId: h.userId,
        listId: ranking.list.id,
        listSlug: ranking.list.slug,
        listName: ranking.list.name,
        theyHaveIWant,
        iHaveTheyWant,
      })
      .from(h)
      .innerJoin(w, tradePair(h, w))
      .where(
        and(
          ne(h.userId, userId),
          sql`cardinality(${theyHaveIWant}) > 0`,
          sql`cardinality(${iHaveTheyWant}) > 0`,
        ),
      )
      .orderBy(
        sql`cardinality(${ranking.first}) desc`,
        sql`cardinality(${ranking.second}) desc`,
        h.userId,
      );

    if (matches.length === 0) {
      return { partners: [], collections: {} };
    }

    const userIds = [...new Set(matches.map((r) => r.userId))];
    const slugs = [
      ...new Set(
        matches.flatMap((r) => [...r.theyHaveIWant, ...r.iHaveTheyWant]),
      ),
    ];

    const [cosmos, indexedCollections] = await Promise.all([
      db.query.cosmoAccounts.findMany({
        where: { userId: { in: userIds }, isPrimary: true },
        columns: { userId: true, username: true },
        with: { user: true },
      }),
      slugs.length > 0
        ? indexer.query.collections.findMany({
            where: { slug: { in: slugs } },
          })
        : Promise.resolve([]),
    ]);

    const identityByUserId = new Map<
      string,
      { username: string; user: PublicUser }
    >();
    for (const cosmo of cosmos) {
      // a banned user can't be offered a trade, so they aren't a partner
      if (!cosmo.userId || !cosmo.user || isBanActive(cosmo.user)) continue;
      identityByUserId.set(cosmo.userId, {
        username: cosmo.username,
        user: toPublicUser(cosmo.user),
      });
    }

    const collections: Record<string, Objekt.Collection> = {};
    for (const c of indexedCollections) {
      collections[c.slug] = Objekt.fromIndexer(c);
    }

    // each partner's pairs, in the order their first pair ranked
    const partners: TradePartner[] = [];
    for (const [partnerUserId, rows] of Map.groupBy(
      matches,
      (row) => row.userId,
    )) {
      const identity = identityByUserId.get(partnerUserId);
      if (!identity) continue;
      partners.push({
        userId: partnerUserId,
        username: identity.username,
        user: identity.user,
        matches: rows.map((row): PartnerListMatch => ({
          listId: row.listId,
          listSlug: row.listSlug,
          listName: row.listName,
          theyHaveIWant: row.theyHaveIWant,
          iHaveTheyWant: row.iHaveTheyWant,
        })),
      });
    }

    // Rank partners by total distinct collections they hold that I want, so a
    // partner with multiple matching trade pairs outranks a one-pair partner
    // with the same per-pair overlap.
    partners.sort((a, b) => {
      const aTotal = new Set(a.matches.flatMap((m) => m.theyHaveIWant)).size;
      const bTotal = new Set(b.matches.flatMap((m) => m.theyHaveIWant)).size;
      return bTotal - aTotal;
    });

    return { partners, collections };
  });

/**
 * The copy of each collection a Trade Matches offer to one partner would
 * trade (readOfferSerials), the caller's from their account `address` and
 * the partner's from each of their accounts holding one: the collections the anchor's
 * trade pair shares with each of the partner's discoverable ones, read here
 * rather than sent, so the request stays small however long the lists are.
 * $sendOffer re-checks whatever changes after this.
 */
export const $fetchOfferSerials = createServerFn({ method: "GET" })
  .validator(offerSerialsInputSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }): Promise<OfferSerials> => {
    const userId = context.session.session.userId;
    const address = await requireLinkedAddress(db, userId, data.address);
    const anchor = await readAnchorPair(data.listId, userId);

    // the partner's pairs, ranked as Trade Matches ranks them
    const h = alias(objektLists, "h");
    const w = alias(objektLists, "w");
    const theyHaveIWant = sharedCollections(h.id, anchor.wantListId);
    const iHaveTheyWant = sharedCollections(w.id, anchor.haveListId);
    const [first, second] =
      anchor.type === "want"
        ? [theyHaveIWant, iHaveTheyWant]
        : [iHaveTheyWant, theyHaveIWant];
    const pairs = await db
      .select({ give: iHaveTheyWant, get: theyHaveIWant })
      .from(h)
      .innerJoin(w, tradePair(h, w))
      .where(
        and(
          eq(h.userId, data.partnerId),
          sql`cardinality(${theyHaveIWant}) > 0`,
          sql`cardinality(${iHaveTheyWant}) > 0`,
        ),
      )
      .orderBy(
        sql`cardinality(${first}) desc`,
        sql`cardinality(${second}) desc`,
        h.id,
      );

    // a list has no cap, so past it a collection shows as unavailable
    const side = (key: "give" | "get") =>
      [...new Set(pairs.flatMap((pair) => pair[key]))].slice(
        0,
        MAX_OFFER_SERIAL_SLUGS,
      );
    const serials = await readOfferSerials(
      { userId, address },
      {
        userId: data.partnerId,
        accounts: await getCosmoLinks(db, data.partnerId),
      },
      { give: side("give"), get: side("get") },
    );
    // only the partner's accounts holding a copy asked for, so no other link of theirs is named
    return {
      give: serials.give,
      get: serials.get.filter((account) =>
        Object.values(account.serials).some((pick) => pick !== null),
      ),
    };
  });

/**
 * The caller's trade pair that a Trade Matches anchor list belongs to: the
 * anchor and the list it's paired with, so partner matches are pair against
 * pair.
 */
async function readAnchorPair(listId: string, userId: string) {
  const myList = await db.query.objektLists.findFirst({
    where: { id: listId, userId },
    columns: {
      id: true,
      type: true,
      userId: true,
      linkedWantListId: true,
    },
    with: {
      linkingHaveList: { columns: { id: true } },
    },
  });
  if (!myList || (myList.type !== "have" && myList.type !== "want")) {
    throw new ExpectedError("not_live_list");
  }
  const [wantListId, haveListId] =
    myList.type === "want"
      ? [myList.id, myList.linkingHaveList?.id ?? null]
      : [myList.linkedWantListId, myList.id];
  if (wantListId === null || haveListId === null) {
    throw new ExpectedError("anchor_not_trade_active");
  }
  return { type: myList.type, wantListId, haveListId };
}

/**
 * What the recipient of a pending offer could put in a counter: the
 * collections either side would give across the caller's trade pairs and
 * the sender's discoverable ones, as Trade Matches pairs them, after the
 * offer's own, with the copy behind each as Trade Matches picks it from the
 * two accounts the offer pinned, which the counter keeps. A hidden list of
 * the sender's never shows. Anyone but the recipient of a pending direct
 * offer or counter gets not found, and an offer on a listing, which can't
 * be countered, is unavailable.
 */
export const $fetchCounterMatches = createServerFn({ method: "GET" })
  .validator(tradeIdInputSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }): Promise<CounterMatches> => {
    const userId = context.session.session.userId;

    // the offer, which only its recipient can counter while it's pending
    const trade = await db.query.tradeOffers.findFirst({
      where: {
        id: data.tradeId,
        kind: "trade",
        status: "pending",
        toUserId: userId,
      },
      columns: { fromUserId: true, fromAddress: true, toAddress: true },
      with: {
        items: { columns: { sender: true, slug: true, listingId: true } },
      },
    });
    if (!trade?.fromUserId || trade.toAddress === null) {
      refuseTrade("trade_not_found");
    }
    if (tradeListingId(trade.items) !== null) refuseTrade("offer_unavailable");
    const address = await requireLinkedAddress(db, userId, trade.toAddress);

    // the caller's trade pairs against each of the sender's discoverable ones
    const mh = alias(objektLists, "mh");
    const mw = alias(objektLists, "mw");
    const h = alias(objektLists, "h");
    const w = alias(objektLists, "w");
    const pairs = await db
      .select({
        give: sharedCollections(w.id, mh.id),
        get: sharedCollections(h.id, mw.id),
      })
      .from(mh)
      .innerJoin(mw, tradePair(mh, mw, false))
      .innerJoin(h, eq(h.userId, trade.fromUserId))
      .innerJoin(w, tradePair(h, w))
      .where(eq(mh.userId, userId));

    // the offer's collections first: the caller gives what was asked of them, and gets what was offered
    const collected = (side: "give" | "get", sender: TradeSide) => [
      ...new Set([
        ...trade.items.flatMap((item) =>
          item.sender === sender && item.slug !== null ? [item.slug] : [],
        ),
        ...pairs.flatMap((pair) => pair[side]),
      ]),
    ];
    const give = collected("give", "to");
    const get = collected("get", "from");

    const indexed = await indexer.query.collections.findMany({
      where: { slug: { in: [...give, ...get] } },
    });
    return {
      partnerId: trade.fromUserId,
      give,
      get,
      collections: Object.fromEntries(
        indexed.map((collection) => [
          collection.slug,
          Objekt.fromIndexer(collection),
        ]),
      ),
      // the offer's collections come first, so they're always within the cap
      serials: await readOfferSerials(
        { userId, address },
        {
          userId: trade.fromUserId,
          // the sender's account the offer pinned, while they still hold it
          accounts: (await getCosmoLinks(db, trade.fromUserId)).filter((link) =>
            isEqual(link.address, trade.fromAddress),
          ),
        },
        {
          give: give.slice(0, MAX_OFFER_SERIAL_SLUGS),
          get: get.slice(0, MAX_OFFER_SERIAL_SLUGS),
        },
      ),
    };
  });

/**
 * Collections on a partner's list that are also on one of mine, matched as an
 * intersection per partner list. Every read is by list id, so the plan never
 * looks a collection up across every list. Mine is read once into an array
 * rather than once per partner list.
 */
function sharedCollections(
  partnerListId: SQLWrapper,
  myListId: SQLWrapper | string,
) {
  return sql<string[]>`array(
    select ${objektListEntries.collectionId} from ${objektListEntries}
    where ${objektListEntries.objektListId} = ${partnerListId}
    intersect
    select unnest(array(
      select ${objektListEntries.collectionId} from ${objektListEntries}
      where ${objektListEntries.objektListId} = ${myListId}
    ))
  )`;
}

/**
 * Generate a Discord have/want list.
 */
export const $generateDiscordList = createServerFn({ method: "POST" })
  .validator(generateDiscordListSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    // fetch lists and associated entries
    const lists = await db.query.objektLists.findMany({
      where: {
        id: {
          in: [data.haveId, data.wantId],
        },
        userId: context.session.session.userId,
      },
      with: {
        entries: true,
      },
    });

    const have = lists.find((l) => l.id === data.haveId);
    const want = lists.find((l) => l.id === data.wantId);

    if (!have || !want) {
      throw new ExpectedError("discord_lists_required");
    }

    // fetch collections from the indexer
    const unique = new Set([
      ...have.entries.map((e) => e.collectionId),
      ...want.entries.map((e) => e.collectionId),
    ]);

    if (unique.size === 0) {
      throw new ExpectedError("discord_list_empty");
    }

    // join the canonical member sort order onto each collection for grouping
    const listCollections = await indexer
      .select({
        slug: collections.slug,
        season: collections.season,
        collectionNo: collections.collectionNo,
        member: collections.member,
        artist: collections.artist,
        memberSortOrder: members.sortOrder,
      })
      .from(collections)
      .leftJoin(members, eq(members.name, collections.member))
      .where(inArray(collections.slug, Array.from(unique)));

    // map into discord format
    const haveCollections = format(
      listCollections,
      have.entries,
      have.type === "sale" ? have.currency : null,
    );
    const wantCollections = format(
      listCollections,
      want.entries,
      want.type === "sale" ? want.currency : null,
    );

    const result = [
      "Have:",
      haveCollections.join("\n"),
      "",
      "Want:",
      wantCollections.join("\n"),
    ].join("\n");

    return result;
  });

type CollectionSubset = Pick<
  Collection,
  "slug" | "member" | "season" | "collectionNo" | "artist"
> & {
  memberSortOrder: number | null;
};

type CollectionWithEntry = CollectionSubset & {
  quantity?: number;
  price?: number | null;
};

/**
 * Formats a list of collections for a single member.
 */
function formatMemberCollections(
  collections: CollectionWithEntry[],
  currency: string | null,
): string {
  return collections
    .map((c) => {
      let label: string;
      if (c.artist === "idntt") {
        label = `${c.season} ${c.collectionNo}`;
      } else {
        const match = c.season.match(/([A-Za-z]+)(\d+)/);
        if (!match) {
          label = `${c.season.at(0)}${c.collectionNo}`;
        } else {
          const [, seasonText, seasonNum] = match;
          const firstLetter = seasonText?.at(0) ?? "";
          const seasonPart = firstLetter.repeat(parseInt(seasonNum ?? "0", 10));
          label = `${seasonPart}${c.collectionNo}`;
        }
      }

      if (currency && c.quantity !== undefined) {
        const qty = c.quantity > 1 ? ` x${c.quantity}` : "";
        const price =
          c.price != null
            ? ` (${c.price.toLocaleString("en")} ${currency})`
            : "";
        return `${label}${qty}${price}`;
      }
      return label;
    })
    .sort()
    .join(", ");
}

/**
 * Format a list of collections and entries into a string, grouped and sorted by member.
 */
function format(
  collectionList: CollectionSubset[],
  entries: ObjektListEntry[],
  currency: string | null,
): string[] {
  // create a map for quick collection lookup by slug
  const collectionsMap = new Map(collectionList.map((c) => [c.slug, c]));

  // group collections by member, carrying entry metadata
  const groupedCollectionsByMember = new Map<string, CollectionWithEntry[]>();
  for (const entry of entries) {
    const collection = collectionsMap.get(entry.collectionId);
    if (collection) {
      const memberCollections =
        groupedCollectionsByMember.get(collection.member) ?? [];
      memberCollections.push({
        ...collection,
        quantity: entry.quantity,
        price: entry.price,
      });
      groupedCollectionsByMember.set(collection.member, memberCollections);
    }
  }

  // sort members by their canonical indexer sort order (carried on each row)
  return Array.from(groupedCollectionsByMember.entries())
    .sort(([, a], [, b]) => {
      const orderA = a[0]?.memberSortOrder ?? Number.MAX_SAFE_INTEGER;
      const orderB = b[0]?.memberSortOrder ?? Number.MAX_SAFE_INTEGER;
      return orderA - orderB;
    })
    .map(([member, memberCollections]) => {
      const formattedCollections = formatMemberCollections(
        memberCollections,
        currency,
      );
      return `${member} ${formattedCollections}`;
    });
}
