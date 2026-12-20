import { decodeCursor, encodeCursor } from "@/lib/server/cursor.server";
import { db } from "@/lib/server/db";
import { indexer } from "@/lib/server/db/indexer";
import { authenticatedMiddleware } from "@/lib/server/middlewares";
import {
  isListMatchNotification,
  isTradeNotification,
  type NotificationCollection,
  type NotificationPage,
  type NotificationRow,
  type NotificationToken,
  type TradeActor,
} from "@/lib/universal/notifications";
import {
  listNotificationsSchema,
  markNotificationsReadSchema,
} from "@/lib/universal/schema/notifications";
import { tradePayment } from "@/lib/universal/trade-listings";
import { type CounterParent, offerCloser } from "@/lib/universal/trades";
import { collections, objekts } from "@apollo/database/indexer/schema";
import {
  cosmoAccounts,
  notifications,
  objektLists,
  tradeMessages,
  tradeOfferItems,
  tradeOffers,
  user,
} from "@apollo/database/web/schema";
import type {
  NotificationType,
  TradeEvent,
  TradeSide,
} from "@apollo/database/web/types";
import { tradeParts } from "@apollo/trades/lifecycle";
import { createServerFn } from "@tanstack/react-start";
import {
  and,
  asc,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

const PAGE_SIZE = 30;

// the notifications about an offer, which say whether it was on a listing
const offerNotificationTypes = new Set<NotificationType>([
  "offer_received",
  "offer_accepted",
  "offer_declined",
  "offer_countered",
  "offer_expired",
  "offer_stale",
]);

/**
 * An actor who isn't the recipient's counterparty is a staff member who
 * wrote in the trade's chat, named as the chat names them.
 */
function tradeActor(row: {
  actorId: string | null;
  actorUsername: string | null;
  actorAvatar: string | null;
  actorName: string | null;
  counterpartyId: string | null;
}): TradeActor | null {
  if (row.actorId === null) {
    return null;
  }
  return row.actorId === row.counterpartyId
    ? {
        kind: "party",
        userId: row.actorId,
        username: row.actorUsername,
        avatar: row.actorAvatar,
      }
    : { kind: "staff", name: row.actorName };
}

/**
 * One page of the current user's notifications, newest first. The bell groups
 * the loaded rows into bursts. The cursor carries `created_at` as Postgres
 * text, which keeps the microseconds a JS Date would drop.
 *
 * A trade notification's counterparty is whichever party of its trade the
 * recipient isn't.
 */
export const $listNotifications = createServerFn({ method: "GET" })
  .validator(listNotificationsSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }): Promise<NotificationPage> => {
    const after = decodeCursor(data.cursor);
    const actor = alias(cosmoAccounts, "actor");
    const actorUser = alias(user, "actor_user");
    const counterparty = alias(cosmoAccounts, "counterparty");
    const counterpartyUser = alias(user, "counterparty_user");
    // the offer a counter answers, which says whether it was a counter too
    const parentOffer = alias(tradeOffers, "parent_offer");
    const counterpartyId = sql<
      string | null
    >`CASE WHEN ${tradeOffers.fromUserId} = ${notifications.userId} THEN ${tradeOffers.toUserId} ELSE ${tradeOffers.fromUserId} END`;
    // the account the trade pinned for the counterparty
    const counterpartyAddress = sql<
      string | null
    >`CASE WHEN ${tradeOffers.fromUserId} = ${notifications.userId} THEN ${tradeOffers.toAddress} ELSE ${tradeOffers.fromAddress} END`;
    const rows = await db
      .select({
        id: notifications.id,
        createdAt: notifications.createdAt,
        cursorAt: sql<string>`${notifications.createdAt}::text`,
        type: notifications.type,
        readAt: notifications.readAt,
        actorId: notifications.actorId,
        actorUsername: actor.username,
        actorAvatar: actorUser.avatar,
        actorName: sql<
          string | null
        >`coalesce(${actor.username}, ${actorUser.username})`,
        listId: objektLists.id,
        listSlug: objektLists.slug,
        collectionId: notifications.collectionId,
        tokenId: notifications.tokenId,
        offerId: tradeOffers.id,
        offerStatus: tradeOffers.status,
        offerProposedBy: tradeOffers.proposedBy,
        counterpartyId,
        counterpartyUsername: counterparty.username,
        counterpartyAvatar: counterpartyUser.avatar,
        // whether an offer is on a listing, which its poster's items name
        onListing: sql<boolean>`case when ${inArray(notifications.type, [
          ...offerNotificationTypes,
        ])} then ${exists(
          db
            .select({ id: tradeOfferItems.id })
            .from(tradeOfferItems)
            .where(
              and(
                eq(tradeOfferItems.offerId, tradeOffers.id),
                isNotNull(tradeOfferItems.listingId),
              ),
            ),
        )} else false end`,
        // what a counter answers: a first offer, or another counter
        counters: sql<
          CounterParent["kind"] | null
        >`case when ${tradeOffers.parentId} is null then null when ${parentOffer.parentId} is null then 'offer' else 'counter' end`,
        // what closed a declined offer when a party didn't, from its declined event
        declined:
          sql<TradeEvent | null>`case when ${notifications.type} = 'offer_declined' then (${db
            .select({ event: tradeMessages.event })
            .from(tradeMessages)
            .where(
              and(
                eq(tradeMessages.tradeId, tradeOffers.id),
                eq(tradeMessages.kind, "event"),
                sql`${tradeMessages.event}->>'type' = 'declined'`,
              ),
            )
            .orderBy(desc(tradeMessages.id))
            .limit(1)}) end`.mapWith(tradeMessages.event),
      })
      .from(notifications)
      .leftJoin(objektLists, eq(objektLists.id, notifications.listId))
      .leftJoin(tradeOffers, eq(tradeOffers.id, notifications.offerId))
      .leftJoin(parentOffer, eq(parentOffer.id, tradeOffers.parentId))
      .leftJoin(
        actor,
        and(eq(actor.userId, notifications.actorId), eq(actor.isPrimary, true)),
      )
      .leftJoin(actorUser, eq(actorUser.id, notifications.actorId))
      .leftJoin(
        counterparty,
        and(
          eq(counterparty.address, counterpartyAddress),
          isNotNull(counterpartyId),
        ),
      )
      .leftJoin(counterpartyUser, eq(counterpartyUser.id, counterpartyId))
      .where(
        and(
          eq(notifications.userId, context.session.session.userId),
          after
            ? sql`(${notifications.createdAt}, ${notifications.id}) < (${after.timestamp}::timestamptz, ${after.id}::uuid)`
            : undefined,
        ),
      )
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(PAGE_SIZE);

    /**
     * The objekts of claimed trades and offers, in posted order: a claim and
     * a received offer show what the side that set the terms sends, by offer
     * id (an offer's proposer, or a claim's poster, `from`), and a stale
     * offer says whose objekt moved.
     */
    const sendsShown = new Map(
      rows.flatMap((r): [string, TradeSide][] =>
        r.offerId !== null &&
        (r.type === "listing_claimed" || r.type === "offer_received")
          ? [[r.offerId, r.offerProposedBy ?? "from"]]
          : [],
      ),
    );
    // an accepted offer says what its proposer, the recipient, sends and pays
    const accepted = new Map(
      rows.flatMap((r): [string, TradeSide][] =>
        r.offerId !== null && r.type === "offer_accepted"
          ? [[r.offerId, r.offerProposedBy ?? "from"]]
          : [],
      ),
    );
    const itemOfferIds = [
      ...sendsShown.keys(),
      ...accepted.keys(),
      ...rows.flatMap((r) =>
        r.offerId !== null && r.type === "offer_stale" ? [r.offerId] : [],
      ),
    ];
    const offerItems =
      itemOfferIds.length === 0
        ? []
        : await db
            .select({
              id: tradeOfferItems.id,
              offerId: tradeOfferItems.offerId,
              kind: tradeOfferItems.kind,
              sender: tradeOfferItems.sender,
              tokenId: tradeOfferItems.tokenId,
              amount: tradeOfferItems.amount,
              currency: tradeOfferItems.currency,
              markedPaidAt: tradeOfferItems.markedPaidAt,
              confirmedAt: tradeOfferItems.confirmedAt,
              method: tradeOfferItems.method,
            })
            .from(tradeOfferItems)
            .where(inArray(tradeOfferItems.offerId, itemOfferIds))
            .orderBy(asc(tradeOfferItems.id));
    const itemsByOffer = Map.groupBy(offerItems, (i) => i.offerId);

    const slugs = [
      ...new Set(
        rows.flatMap((r) => (r.collectionId === null ? [] : [r.collectionId])),
      ),
    ];
    const tokenIds = [
      ...new Set([
        ...rows.flatMap((r) => (r.tokenId === null ? [] : [r.tokenId])),
        ...offerItems.flatMap((i) =>
          i.tokenId !== null && i.sender === sendsShown.get(i.offerId)
            ? [i.tokenId]
            : [],
        ),
      ]),
    ];
    const collectionColumns = {
      slug: collections.slug,
      name: collections.collectionId,
      frontImage: collections.frontImage,
      frontImageVersion: collections.frontImageVersion,
    };
    const pageCollections =
      slugs.length === 0
        ? []
        : await indexer
            .select(collectionColumns)
            .from(collections)
            .where(inArray(collections.slug, slugs));
    const pageTokens =
      tokenIds.length === 0
        ? []
        : await indexer
            .select({
              id: objekts.id,
              serial: objekts.serial,
              collection: collectionColumns,
            })
            .from(objekts)
            .innerJoin(collections, eq(objekts.collectionId, collections.id))
            .where(inArray(objekts.id, tokenIds.map(String)));
    const collectionsBySlug = new Map<string, NotificationCollection>(
      pageCollections.map((c) => [c.slug, c]),
    );
    const tokensById = new Map(pageTokens.map((t) => [Number(t.id), t]));
    const toToken = (tokenId: number): NotificationToken => {
      const token = tokensById.get(tokenId);
      return {
        tokenId,
        serial: token?.serial ?? null,
        collection: token?.collection ?? null,
      };
    };

    const last = rows.at(-1);
    return {
      // the joins are present for every row of the type (notifications_subject_chk)
      rows: rows.flatMap((row): NotificationRow[] => {
        if (isListMatchNotification(row.type)) {
          return row.actorId === null ||
            row.listId === null ||
            row.listSlug === null
            ? []
            : [
                {
                  kind: "list_match",
                  id: row.id,
                  createdAt: row.createdAt,
                  type: row.type,
                  unread: row.readAt === null,
                  actor: {
                    userId: row.actorId,
                    username: row.actorUsername,
                    avatar: row.actorAvatar,
                  },
                  list: { id: row.listId, slug: row.listSlug },
                  collection:
                    row.collectionId === null
                      ? null
                      : (collectionsBySlug.get(row.collectionId) ?? null),
                },
              ];
        }
        if (
          !isTradeNotification(row.type) ||
          row.offerId === null ||
          row.offerStatus === null
        ) {
          return [];
        }
        const all = itemsByOffer.get(row.offerId) ?? [];
        const items = all.filter((i) => i.kind === "objekt");
        const shown = sendsShown.get(row.offerId);
        // the poster hears of a claim, and an offer's proposer of its acceptance
        const recipient =
          row.type === "listing_claimed" ? shown : accepted.get(row.offerId);
        return [
          {
            kind: "trade",
            id: row.id,
            createdAt: row.createdAt,
            type: row.type,
            unread: row.readAt === null,
            actor: tradeActor(row),
            counterparty:
              row.counterpartyId === null
                ? null
                : {
                    userId: row.counterpartyId,
                    username: row.counterpartyUsername,
                    avatar: row.counterpartyAvatar,
                  },
            offer: { id: row.offerId, status: row.offerStatus },
            token: row.tokenId === null ? null : toToken(row.tokenId),
            onListing: row.onListing,
            counters: row.counters,
            closer: offerCloser(row.declined),
            // only an offer's proposer hears it went stale
            tokenYours:
              row.type === "offer_stale" &&
              items.find((i) => i.tokenId === row.tokenId)?.sender ===
                row.offerProposedBy,
            objekts:
              shown === undefined
                ? []
                : items.flatMap((i) =>
                    i.sender === shown && i.tokenId !== null
                      ? [toToken(i.tokenId)]
                      : [],
                  ),
            asked:
              row.type === "offer_received" && shown !== undefined
                ? items.filter((i) => i.sender !== shown).length
                : 0,
            payment: tradePayment(all),
            yourPart:
              recipient === undefined ? null : tradeParts(all)[recipient],
          },
        ];
      }),
      nextCursor:
        rows.length === PAGE_SIZE && last
          ? encodeCursor(last.cursorAt, last.id)
          : undefined,
    };
  });

/**
 * Mark the given notifications read, or all of them.
 */
export const $markNotificationsRead = createServerFn({ method: "POST" })
  .validator(markNotificationsReadSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    await db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(
        and(
          eq(notifications.userId, context.session.session.userId),
          "ids" in data
            ? inArray(notifications.id, data.ids)
            : isNull(notifications.readAt),
        ),
      );
    return true;
  });

/**
 * Count unread notifications for the current user — used by the header badge.
 */
export const $unreadNotificationCount = createServerFn({ method: "GET" })
  .middleware([authenticatedMiddleware])
  .handler(({ context }) =>
    db.$count(
      notifications,
      and(
        eq(notifications.userId, context.session.session.userId),
        isNull(notifications.readAt),
      ),
    ),
  );
