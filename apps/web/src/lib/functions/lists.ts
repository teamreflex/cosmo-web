import { toPublicUser } from "@/lib/server/auth.server";
import { getCosmoAddress } from "@/lib/server/cosmo-accounts.server";
import { db } from "@/lib/server/db";
import { indexer } from "@/lib/server/db/indexer";
import { authenticatedMiddleware, cosmoMiddleware } from "@/lib/server/middlewares";
import { assertSupportedCurrency, fetchLatestFxRate } from "@/lib/server/objekts/fx.server";
import { ExpectedError } from "@/lib/universal/errors/expected";
import type { ListShelfItem } from "@/lib/universal/lists";
import { sanitizeUuid } from "@/lib/universal/parsers";
import {
  createObjektListSchema,
  deleteObjektListSchema,
  updateObjektListSchema,
} from "@/lib/universal/schema/objekt-list";
import { createSlug } from "@/lib/utils";
import { objektLists } from "@apollo/database/web/schema";
import { redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { and, eq } from "drizzle-orm";
import * as z from "zod";

/**
 * Fetch a single objekt list along with the latest USD FX rate for its
 * currency, so the client can convert its prices into the viewer's display
 * currency. Have and want lists also carry the list they're paired with for
 * trading.
 */
export const $fetchObjektList = createServerFn({ method: "GET" })
  .validator(
    z.union([z.object({ id: z.string() }), z.object({ userId: z.string(), slug: z.string() })]),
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

    const fxRateToUsd = list.currency ? await fetchLatestFxRate(list.currency) : null;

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

    const slugs = [...new Set(lists.flatMap((l) => l.entries.map((e) => e.collectionId)))];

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

    const fxRateToUsd = list.currency ? await fetchLatestFxRate(list.currency) : null;

    const { user, ...listData } = list;
    const { cosmoAccount, ...userRow } = user;
    const owner = toPublicUser(userRow);

    return {
      ...listData,
      fxRateToUsd,
      user: owner,
      // an OAuth-only account has no username, and its provider name is only public beside its socials
      userDisplay: owner.username ?? (owner.showSocials ? userRow.name : undefined),
      cosmoUsername: cosmoAccount?.username,
    };
  });

/**
 * Create a new regular or sale objekt list. A sale list takes serials its owner holds, so it
 * requires a linked COSMO account. Have/want lists go through $createLiveList instead.
 */
export const $createObjektList = createServerFn({ method: "POST" })
  .validator(createObjektListSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    if (data.type !== "regular" && data.type !== "sale") {
      throw new Error("Use $createLiveList for have/want lists.");
    }
    if (data.type === "sale") {
      const link = await getCosmoAddress(db, context.session.session.userId);
      if (link.kind === "none") {
        throw new ExpectedError("cosmo_not_linked");
      }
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
          .where(and(eq(objektLists.id, data.pairListId), eq(objektLists.userId, userId)));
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
        and(eq(objektLists.id, data.id), eq(objektLists.userId, context.session.session.userId)),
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
      } else if (target.linkedWantListId !== null && target.linkedWantListId !== data.id) {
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
          data.type === "have" ? { ...baseUpdate, linkedWantListId: data.pairListId } : baseUpdate,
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
        and(eq(objektLists.id, data.id), eq(objektLists.userId, context.session.session.userId)),
      );

    throw redirect({ to: "/" });
  });
