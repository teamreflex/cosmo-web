import { toPublicUser } from "@/lib/server/auth.server";
import { getCosmoLinks, requireLinkedAddress } from "@/lib/server/cosmo-accounts.server";
import { db } from "@/lib/server/db";
import { indexer } from "@/lib/server/db/indexer";
import { authenticatedMiddleware } from "@/lib/server/middlewares";
import { tradePair } from "@/lib/server/objekts/lists.server";
import { readOfferSerials } from "@/lib/server/trades/offer.server";
import { refuseTrade } from "@/lib/server/trades/trade.server";
import type { PublicUser } from "@/lib/universal/auth";
import { ExpectedError } from "@/lib/universal/errors/expected";
import type {
  CounterMatches,
  PartnerListMatch,
  PartnerMatchRow,
  TradePartner,
  TradePartnersResponse,
} from "@/lib/universal/lists";
import { Objekt } from "@/lib/universal/objekt-conversion";
import { findTradePartnersSchema } from "@/lib/universal/schema/objekt-list";
import {
  MAX_OFFER_SERIAL_SLUGS,
  offerSerialsInputSchema,
  tradeIdInputSchema,
} from "@/lib/universal/schema/trades";
import type { OfferSerials } from "@/lib/universal/trades";
import { tradingRefusal } from "@apollo/auth/market-ban";
import { objektListEntries, objektLists } from "@apollo/database/web/schema";
import type { TradeSide } from "@apollo/database/web/types";
import { tradeListingId } from "@apollo/trades/lifecycle";
import { isEqual } from "@apollo/util";
import { createServerFn } from "@tanstack/react-start";
import { and, eq, ne, sql, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

/**
 * Find trade partners for a single live list. Surfaces only mutual matches:
 * the partner must hold something in this anchor (or want it, depending on
 * anchor type) AND must want something the current user already holds (or
 * holds something the current user wants). Anchor must be trade-active, and
 * a user banned from the app or the market is never a partner.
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
    const slugs = [...new Set(matches.flatMap((r) => [...r.theyHaveIWant, ...r.iHaveTheyWant]))];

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

    const identityByUserId = new Map<string, { username: string; user: PublicUser }>();
    for (const cosmo of cosmos) {
      // a user with either ban can't be offered a trade, so they aren't a partner
      if (!cosmo.userId || !cosmo.user || tradingRefusal(cosmo.user) !== null) continue;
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
    for (const [partnerUserId, rows] of Map.groupBy(matches, (row) => row.userId)) {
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
      anchor.type === "want" ? [theyHaveIWant, iHaveTheyWant] : [iHaveTheyWant, theyHaveIWant];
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
      .orderBy(sql`cardinality(${first}) desc`, sql`cardinality(${second}) desc`, h.id);

    // a list has no cap, so past it a collection shows as unavailable
    const side = (key: "give" | "get") =>
      [...new Set(pairs.flatMap((pair) => pair[key]))].slice(0, MAX_OFFER_SERIAL_SLUGS);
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
        indexed.map((collection) => [collection.slug, Objekt.fromIndexer(collection)]),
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
 * Collections on a partner's list that are also on one of mine. Written as
 * `(... in (...)) is true`, mine is hashed once and each partner's list is
 * filtered by it. A plain `in` becomes a join, whose plan looks each of the
 * partner's collections up across every list.
 */
function sharedCollections(partnerListId: SQLWrapper, myListId: SQLWrapper | string) {
  return sql<string[]>`array(
    select distinct ${objektListEntries.collectionId} from ${objektListEntries}
    where ${objektListEntries.objektListId} = ${partnerListId}
      and (${objektListEntries.collectionId} in (
        select ${objektListEntries.collectionId} from ${objektListEntries}
        where ${objektListEntries.objektListId} = ${myListId}
      )) is true
  )`;
}
