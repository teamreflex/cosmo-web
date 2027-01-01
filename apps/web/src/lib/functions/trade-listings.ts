import {
  getCosmoLinks,
  requireHeldAddress,
  requireLinkedAddress,
} from "@/lib/server/cosmo-accounts.server";
import { db } from "@/lib/server/db";
import { authenticatedMiddleware, authMiddleware } from "@/lib/server/middlewares";
import { consumeRateLimit } from "@/lib/server/rate-limit.server";
import { publishTradeUpdates } from "@/lib/server/trade-events.server";
import {
  type ClaimSender,
  insertClaim,
  insertTrade,
  lockAndRecheck,
  preflightClaim,
  recheckClaim,
  refuseUnchangedCounter,
} from "@/lib/server/trades/claim.server";
import { counterableOffer } from "@/lib/server/trades/counter.server";
import { readListingViewer, readPublicListing } from "@/lib/server/trades/detail.server";
import {
  countRangeMatches,
  liveItem,
  readIndexerTokens,
  readTokenStates,
} from "@/lib/server/trades/holdings.server";
import {
  checkTerms,
  creditLiveTrades,
  editedListing,
  endListingOffers,
  insertTerms,
  keepNeeds,
  listingArrays,
  listingRefusal,
  listingTrades,
  lockLinkedPoster,
  lockListingTrades,
  lockPoster,
  ownListing,
  paymentColumns,
  posterRow,
  readGivenTokens,
  readReceived,
  readRecentBumps,
  recheckTokens,
  refuseEdit,
  refuseUnitsChange,
  unitColumns,
} from "@/lib/server/trades/listings.server";
import {
  answerOffer,
  endTrade,
  holdDrain,
  insertTradeEvent,
  lockParties,
  lockPartyTrade,
  notifyUsers,
  partyTrade,
  readDrainSeq,
  refusePoster,
} from "@/lib/server/trades/trade.server";
import { ExpectedError } from "@/lib/universal/errors/expected";
import { postListingInputSchema, tradeListingInputSchema } from "@/lib/universal/schema/trades";
import {
  type ListingViewer,
  type ListingWriteResult,
  poolItems,
  type TradeListing,
} from "@/lib/universal/trade-listings";
import {
  lockedObjekts,
  tradeListingWants,
  tradeOfferItems,
  tradeOffers,
} from "@apollo/database/web/schema";
import { bumpUpdatedAt } from "@apollo/database/web/sql";
import { liveTradeStatuses, openTradeStatuses } from "@apollo/database/web/types";
import { MAX_LISTING_OPTIONS, MAX_WANT_ROWS } from "@apollo/trades/caps";
import { tokenRefusals } from "@apollo/trades/holdings";
import { listingTransition } from "@apollo/trades/lifecycle";
import {
  claimListingInputSchema,
  counterListingOfferInputSchema,
  editListingInputSchema,
  listingIdInputSchema,
  offeredTokensInputSchema,
  tradeTokenStatesInputSchema,
} from "@apollo/trades/listing";
import { rangesSchema } from "@apollo/trades/range";
import { BUMP_COOLDOWN, MAX_BUMPS } from "@apollo/trades/timers";
import { createServerFn } from "@tanstack/react-start";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import * as z from "zod";

/**
 * Post a trade listing from one of the caller's linked accounts, which the
 * listing pins as its `from_address`. A token the poster can't offer from it
 * comes back as a refusal naming it, so the composer can show its serial;
 * everything else that stops the post throws an ExpectedError.
 */
export const $postListing = createServerFn({ method: "POST" })
  .validator(postListingInputSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data: { address: input, listing: data }, context }) => {
    const userId = context.session.user.id;
    const actor = {
      userId,
      address: await requireLinkedAddress(db, userId, input),
    };
    await consumeRateLimit({
      key: `listing-post:${actor.userId}`,
      limit: 10,
      window: "10 minutes",
    });

    const terms = await checkTerms(actor.address, data);
    if (terms.kind === "token_unavailable") return terms;

    return db.transaction(async (tx): Promise<ListingWriteResult> => {
      const { address } = await lockLinkedPoster(tx, actor);
      const refusal = await recheckTokens(tx, address, terms);
      if (refusal) return refusal;

      const [listing] = await tx
        .insert(tradeOffers)
        .values({
          kind: "listing",
          status: "open",
          fromUserId: actor.userId,
          fromAddress: address,
          ...unitColumns(data.units),
          note: data.note,
          ...listingArrays(terms.offered),
          ...paymentColumns(data.payment),
        })
        .returning({ id: tradeOffers.id });
      if (!listing) throw new Error("Listing insert returned no row");

      await insertTerms(tx, listing.id, terms);
      return { kind: "saved", listingId: listing.id };
    });
  });

/**
 * Replace the terms of the caller's open listing: the arrays, the unit size
 * or a buy listing's most units, the note, its items and its wants. It stays
 * pinned to the account it was posted from, whose objekts it offers, and the
 * poster must still hold it. Refusals follow a fixed order: the poster, then
 * the listing (missing or not theirs, closed), then the account, then the
 * wants, then, under the poster's lock, the account again, then, under the
 * listing's lock, a change of kind or most units its trades rule out
 * (refuseUnitsChange()), then the offered tokens. Its live trades keep their
 * own copies of the objekts they took, whatever the edit drops, but its
 * pending offers were made on the old terms, so they turn stale and each
 * claimer hears of the offers and counters they proposed, not of the
 * poster's own counters. What its live trades bring counts toward the new
 * wants (creditLiveTrades()). Both are locked before the listing
 * (docs/locking.md), so an offer sent or a trade started after they were
 * read refuses the edit with `listing_updated`, as does a trade completed
 * since the form started from what the poster still needed (`received`).
 * `bumped_at` never changes, so the listing keeps its place in the feed.
 */
export const $editListing = createServerFn({ method: "POST" })
  .validator(editListingInputSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    const userId = context.session.user.id;
    await consumeRateLimit({
      key: `listing-edit:${userId}`,
      limit: 20,
      window: "10 minutes",
    });

    refusePoster((await posterRow(db, userId))[0]);
    const [own] = await ownListing(db, userId, data.listingId);
    refuseEdit(own);
    // the listing's own account, which nothing rewrites once it's posted
    const actor = {
      userId,
      address: await requireLinkedAddress(db, userId, own.fromAddress),
    };
    const terms = await checkTerms(actor.address, data, data.listingId);
    if (terms.kind === "token_unavailable") return terms;
    const seen = await listingTrades(db, userId, data.listingId, ["pending"]);
    const seenTrades = await listingTrades(db, userId, data.listingId, liveTradeStatuses);
    const given = await readGivenTokens(data.closes ? seenTrades : []);

    const { result, ended } = await db.transaction(
      async (tx): Promise<{ result: ListingWriteResult; ended: string[] }> => {
        // the poster and the claimers, then the live trades, the offers and the listing
        const { address, users } = await lockLinkedPoster(
          tx,
          actor,
          seen.map((offer) => offer.toUserId),
        );
        const trades = await lockListingTrades(tx, seenTrades, liveTradeStatuses);
        const offers = await lockListingTrades(tx, seen, ["pending"]);
        const [listing] = await ownListing(tx, actor.userId, data.listingId).for("update");
        refuseEdit(listing);
        await refuseUnitsChange(tx, listing, data.units);
        const locked = new Set([...trades, ...offers].map(({ id }) => id));
        const now = await listingTrades(tx, userId, data.listingId, openTradeStatuses);
        const needs = await readReceived(tx, data.listingId);
        if (now.some(({ id }) => !locked.has(id)) || needs.received !== data.received) {
          throw new ExpectedError("listing_updated");
        }
        const refusal = await recheckTokens(tx, address, terms);
        if (refusal) return { result: refusal, ended: [] };

        await tx
          .update(tradeOffers)
          .set({
            ...listingArrays(terms.offered),
            ...unitColumns(data.units),
            note: data.note,
            ...paymentColumns(data.payment),
            updatedAt: bumpUpdatedAt,
          })
          .where(eq(tradeOffers.id, data.listingId));
        await tx
          .delete(tradeOfferItems)
          .where(and(eq(tradeOfferItems.offerId, data.listingId), isNull(tradeOfferItems.leftAt)));
        await tx.delete(tradeListingWants).where(eq(tradeListingWants.listingId, data.listingId));
        const edited = needs.closes && data.closes ? keepNeeds(terms) : terms;
        const wantIds = await insertTerms(tx, data.listingId, edited);
        await creditLiveTrades(tx, trades, given, edited, wantIds);
        return {
          result: { kind: "saved", listingId: data.listingId },
          ended: await endListingOffers(tx, actor.userId, offers, users, "edit"),
        };
      },
    );
    await publishTradeUpdates(ended);
    return result;
  });

/**
 * Close the caller's open listing; its live trades carry on, the claimers' pending offers and
 * counters are declined by the listing, which they hear, and the poster's own counters are
 * withdrawn unannounced.
 * The offers are locked before the listing (docs/locking.md); one sent after they were read is left
 * for trade-timers.
 * Anyone else's listing, and any trade row, is not found whatever its status; the poster's own
 * closed listing says so.
 */
export const $withdrawListing = createServerFn({ method: "POST" })
  .validator(listingIdInputSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    const userId = context.session.user.id;
    const { from, to } = listingTransition("withdraw");
    const seen = await listingTrades(db, userId, data.listingId, ["pending"]);
    const ended = await db.transaction(async (tx) => {
      // the poster and the claimers, then the offers, then the listing
      const users = await lockPoster(
        tx,
        userId,
        seen.map((offer) => offer.toUserId),
      );
      const offers = await lockListingTrades(tx, seen, ["pending"]);
      const [withdrawn] = await tx
        .update(tradeOffers)
        .set({ status: to, endedAt: sql`now()`, updatedAt: bumpUpdatedAt })
        .where(
          and(
            eq(tradeOffers.id, data.listingId),
            eq(tradeOffers.kind, "listing"),
            eq(tradeOffers.fromUserId, userId),
            inArray(tradeOffers.status, [...from]),
          ),
        )
        .returning({ id: tradeOffers.id });
      if (withdrawn) {
        return endListingOffers(tx, userId, offers, users, "withdraw");
      }

      const [listing] = await ownListing(tx, userId, data.listingId);
      throw new ExpectedError(listingRefusal(listing) ?? "listing_closed");
    });
    await publishTradeUpdates(ended);
  });

/**
 * Move the caller's open listing to the top of the feed, at most once per
 * BUMP_COOLDOWN since it was posted or last bumped, and at most MAX_BUMPS of
 * their listings in any BUMP_WINDOW, judged by the database's clock. A poster
 * out of bumps is refused for that first, whichever listing they name. Then
 * anyone else's listing, and any trade row, is not found whatever its status;
 * the poster's own closed listing says so. Returns how many bumps they have
 * left.
 */
export const $bumpListing = createServerFn({ method: "POST" })
  .validator(listingIdInputSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    const userId = context.session.user.id;
    return db.transaction(async (tx) => {
      // a poster's bumps run one at a time, so two at once can't both take their last
      await lockParties(tx, [userId], "no key update");
      const { length: used } = await readRecentBumps(tx, userId);
      if (used >= MAX_BUMPS) throw new ExpectedError("listing_bump_limit");

      const [bumped] = await tx
        .update(tradeOffers)
        .set({
          bumpedAt: sql`now()`,
          // a bump changes nothing a claim judges, so claims made on the listing as it was still land
          updatedAt: sql`${tradeOffers.updatedAt}`,
        })
        .where(
          and(
            eq(tradeOffers.id, data.listingId),
            eq(tradeOffers.kind, "listing"),
            eq(tradeOffers.fromUserId, userId),
            eq(tradeOffers.status, "open"),
            sql`${tradeOffers.bumpedAt} <= now() - make_interval(secs => ${BUMP_COOLDOWN / 1000})`,
          ),
        )
        .returning({ id: tradeOffers.id });
      if (bumped) return { left: MAX_BUMPS - used - 1 };

      const [listing] = await ownListing(tx, userId, data.listingId);
      throw new ExpectedError(listingRefusal(listing) ?? "listing_bump_too_soon");
    });
  });

/**
 * Accept some units of a listing for one of its options as one of the
 * caller's linked accounts, which gives the tokens and becomes the trade's
 * `to_address`: the poster's objekts the claimer picked from the pool and
 * the tokens they give, one list per want row of that option, as of the
 * listing's `updated_at` they saw. Each claim is its own trade, and claims
 * on one listing run side by side as long as they pick different objekts; a
 * claimer holds one live trade per listing. An option with a range row, or
 * an amount the claimer offers for its payment, makes it an offer instead
 * (claimTerms()): the same request, checked the same way, sends the poster a
 * pending offer at that amount that reserves nothing and that they accept or
 * decline, and a claimer holds one live trade or pending offer per listing.
 * Every refusal is an ExpectedError and writes nothing. The order they're
 * checked in is fixed, so the same request always gets the same answer.
 * Returns the trade's id and whether it is a pending offer.
 */
export const $claimListing = createServerFn({ method: "POST" })
  .validator(claimListingInputSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    const userId = context.session.user.id;
    const links = await getCosmoLinks(db, userId);
    const actor = { userId, address: requireHeldAddress(links, data.address) };
    await consumeRateLimit({
      key: `listing-claim:${actor.userId}`,
      limit: 10,
      window: "10 minutes",
    });

    const sender: ClaimSender = {
      by: "to",
      claimer: actor,
      links,
      countered: null,
    };
    const drained = await readDrainSeq(db);
    const preflight = await preflightClaim(sender, data);
    const claim = await db.transaction(async (tx) => {
      // what the drain has passed since can have taken a copy away
      if ((await holdDrain(tx)) !== drained) {
        preflight.states = await readIndexerTokens([...preflight.states.keys()]);
      }
      return insertClaim(tx, actor, preflight, await lockAndRecheck(tx, sender, preflight));
    });
    await publishTradeUpdates([claim.tradeId]);
    return claim;
  });

/**
 * Answer a pending offer on a listing with a counter, from whichever party it waits on.
 * The counter is judged as a fresh offer on the listing as it is now, each refusal told in the
 * caller's words.
 * It is always written pending, reserving nothing, even when its terms sent as a first request
 * would claim at once.
 * `counter_unchanged` is checked after the rechecks, so an unchanged counter on an objekt that
 * became unavailable gets that objekt's refusal. Returns the counter's id.
 */
export const $counterListingOffer = createServerFn({ method: "POST" })
  .validator(counterListingOfferInputSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data: { tradeId, ...terms }, context }) => {
    const userId = context.session.user.id;
    const parties = await partyTrade(userId, tradeId);
    // an offer that moved on, or the caller's own, is refused before any rate limit or indexer work
    const offer = counterableOffer(userId, tradeId, parties);
    const { claimer } = offer;
    const links = await getCosmoLinks(db, userId);
    // the caller still holds their own pinned account
    requireHeldAddress(links, offer.by === "from" ? parties.fromAddress : claimer.address);
    const sender: ClaimSender =
      offer.by === "from"
        ? { by: "from", claimer, countered: tradeId }
        : { by: "to", claimer, links, countered: tradeId };
    await consumeRateLimit({
      key: `listing-claim:${userId}`,
      limit: 10,
      window: "10 minutes",
    });

    const preflight = await preflightClaim(sender, {
      ...terms,
      listingId: offer.listingId,
      option: offer.option,
    });
    const counterId = await db.transaction(async (tx) => {
      // both users, then the offer, then the listing (docs/locking.md)
      const { users, trade, by } = await lockPartyTrade(
        tx,
        userId,
        tradeId,
        parties,
        "no key update",
      );
      const next = answerOffer(trade, { type: "counter", by });
      const { toAddress } = await recheckClaim(tx, sender, preflight, users);
      refuseUnchangedCounter(trade, preflight);

      // the counter starts its own 72 hours, and the original ends pointing at it
      const id = await insertTrade(tx, claimer.userId, preflight, toAddress, {
        kind: "offer",
        by,
        parentId: trade.id,
      });
      await endTrade(tx, trade, next, users);
      await insertTradeEvent(tx, trade.id, {
        type: "countered",
        counterId: id,
      });
      await notifyUsers(
        tx,
        users.filter((row) => row.id !== userId),
        {
          type: "offer_countered",
          offerId: id,
          actorId: userId,
          tokenId: null,
        },
      );
      return id;
    });
    await publishTradeUpdates([tradeId, counterId]);
    return { tradeId: counterId };
  });

/**
 * How many collections each range row matches, in total and per range, and how many of those have
 * a Reprint Series version, in the rows' order, for the composer's preview and the listing page
 * (every option's rows). POST although it only reads, because a listing's rows can hold more values
 * than fit in a URL.
 */
export const $fetchRangeMatchCounts = createServerFn({ method: "POST" })
  .validator(
    z
      .array(rangesSchema)
      .min(1)
      .max(MAX_WANT_ROWS * MAX_LISTING_OPTIONS),
  )
  .handler(({ data }) => countRangeMatches(data));

/**
 * The locked tokens of one of the caller's accounts and the tokens in its
 * live trades, which the composer and the claim's pickers grey out. Tokens
 * in open listings aren't live, so they stay pickable, and so do those live
 * in the trades of the listing being edited, which Save keeps.
 */
export const $fetchTradeTokenStates = createServerFn({ method: "GET" })
  .validator(tradeTokenStatesInputSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    const userId = context.session.user.id;
    const address = await requireLinkedAddress(db, userId, data.address);
    const edited = await editedListing(userId, data.listingId);
    // the caller's locks and live trade tokens, in one statement
    const rows = await db
      .select({
        tokenId: sql<number | null>`${lockedObjekts.tokenId}`.as("token_id"),
        flag: sql<"locked" | "live">`'locked'`.as("flag"),
      })
      .from(lockedObjekts)
      .where(and(eq(lockedObjekts.address, address), eq(lockedObjekts.locked, true)))
      .union(
        db
          .select({
            tokenId: sql<number | null>`${tradeOfferItems.tokenId}`.as("token_id"),
            flag: sql<"locked" | "live">`'live'`.as("flag"),
          })
          .from(tradeOfferItems)
          .innerJoin(tradeOffers, eq(tradeOfferItems.offerId, tradeOffers.id))
          .where(
            and(
              liveItem(edited),
              or(eq(tradeOffers.fromAddress, address), eq(tradeOffers.toAddress, address)),
            ),
          ),
      )
      .orderBy(sql`token_id`);

    return {
      locked: rows.flatMap((row) =>
        row.flag === "locked" && row.tokenId !== null ? [row.tokenId] : [],
      ),
      live: rows.flatMap((row) =>
        row.flag === "live" && row.tokenId !== null ? [row.tokenId] : [],
      ),
    };
  });

/**
 * Which of the objekts the caller offers from one of their accounts they
 * couldn't offer right now, and why, so the composer and their own listing
 * flag them before Post or Save refuses them. An edit names its listing,
 * which exempts the listing's own trades as Save does.
 */
export const $fetchOfferedTokenRefusals = createServerFn({ method: "GET" })
  .validator(offeredTokensInputSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    const userId = context.session.user.id;
    const address = await requireLinkedAddress(db, userId, data.address);
    return tokenRefusals(
      data.tokenIds,
      await readTokenStates(address, data.tokenIds, await editedListing(userId, data.listingId)),
      address,
    );
  });

/**
 * A listing's public detail (readPublicListing()) and the session's side of it, or null when the
 * id isn't a listing.
 * The viewer's own reads come after the public one: a candidate takes their free count from its
 * items and is read at the account `address` names.
 */
export const $fetchTradeListing = createServerFn({ method: "GET" })
  .validator(tradeListingInputSchema)
  .middleware([authMiddleware])
  .handler(
    async ({ data, context }): Promise<{ listing: TradeListing; viewer: ListingViewer } | null> => {
      const read = await readPublicListing(data.listingId);
      if (read === null) return null;
      const { listing, poster } = read;
      return {
        listing,
        viewer: await readListingViewer(
          {
            id: listing.id,
            status: listing.state.status,
            fromUserId: poster.userId,
            fromAddress: poster.address,
            units: listing.units,
            options: listing.options,
            pool: poolItems(listing).map((item) => item.tokenId),
            free: listing.items.filter((item) => item.availability.kind === "free").length,
            posterRefusal: poster.refusal,
          },
          context.session?.user.id,
          data.address,
        ),
      };
    },
  );
