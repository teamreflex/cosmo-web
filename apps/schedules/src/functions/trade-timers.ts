import { Discord } from "@/discord";
import {
  closeSpentListings,
  disputeAtDeadline,
  endTrade,
  insertTradeEvents,
  insertTradeNotifications,
  lockLiveTrades,
  lockUsers,
  publishTradeUpdates,
  type TradeEventRow,
  type TradeNotification,
} from "@/trades";
import {
  listDrainCursor,
  tradeOfferItems,
  tradeOffers,
} from "@apollo/database/web/schema";
import { bumpUpdatedAt } from "@apollo/database/web/sql";
import type { TradeSide } from "@apollo/database/web/types";
import { DatabaseWeb } from "@apollo/services/database-web";
import type { DisputeAlert } from "@apollo/trades/disputes";
import {
  offerTransition,
  proposerId,
  transition,
} from "@apollo/trades/lifecycle";
import { DRAIN_CURSOR_NAME } from "@apollo/trades/timers";
import {
  and,
  asc,
  eq,
  exists,
  inArray,
  lte,
  ne,
  sql,
  type SQLWrapper,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Effect } from "effect";
import type { ScheduledTask } from "../task";

// how far the watermark may trail the clock before the drain looks stuck
const MAX_WATERMARK_LAG = 10 * 60 * 1000;

const BATCH_SIZE = 100;

/**
 * Expire the pending offers whose 72 hours have passed on the database's
 * clock, end the pending offers on listings that closed, then end the
 * accepted trades whose deadline the drain's chain-time
 * watermark has passed, never the clock, timing each out, completing it or,
 * with something sent or a payment marked paid and something still owed,
 * disputing it for staff.
 * Runs every minute so an offer or trade ends within a minute of its time.
 * The locking is explained in apps/schedules/CLAUDE.md.
 */
export const tradeTimersTask = {
  name: "trade-timers",
  cron: "*/1 * * * *",
  effect: Effect.gen(function* () {
    const db = yield* DatabaseWeb;
    const discord = yield* Discord;

    // the literal kind and status let trade_offers_expiry_idx serve both scans
    const pendingOffer = sql`${tradeOffers.kind} = 'trade' AND ${tradeOffers.status} = 'pending'`;

    /**
     * Each pass scans for due offers before opening its transaction, so a
     * minute with nothing due opens none; its update re-checks each offer
     * under the lock.
     */
    const dueExpiry = yield* db
      .select({
        id: tradeOffers.id,
        fromUserId: tradeOffers.fromUserId,
        toUserId: tradeOffers.toUserId,
      })
      .from(tradeOffers)
      .where(and(pendingOffer, lte(tradeOffers.expiresAt, sql`now()`)))
      .orderBy(asc(tradeOffers.expiresAt), asc(tradeOffers.id))
      .limit(BATCH_SIZE);
    const expired =
      dueExpiry.length === 0
        ? []
        : yield* db.transaction((tx) =>
            Effect.gen(function* () {
              // users, then the offers in id order (docs/locking.md)
              const locked = yield* lockUsers(
                tx,
                dueExpiry.flatMap((offer) => [
                  offer.fromUserId,
                  offer.toUserId,
                ]),
              );
              const ids = dueExpiry.map((offer) => offer.id);
              yield* tx
                .select({ id: tradeOffers.id })
                .from(tradeOffers)
                .where(inArray(tradeOffers.id, ids))
                .orderBy(asc(tradeOffers.id))
                .for("no key update");

              // an offer accepted, answered or withdrawn since the scan is left alone
              const { from, to } = offerTransition("expire");
              const offers = yield* tx
                .update(tradeOffers)
                .set({
                  status: to,
                  endedAt: sql`now()`,
                  updatedAt: bumpUpdatedAt,
                })
                .where(
                  and(
                    inArray(tradeOffers.id, ids),
                    eq(tradeOffers.status, from),
                    lte(tradeOffers.expiresAt, sql`now()`),
                  ),
                )
                .returning({
                  id: tradeOffers.id,
                  fromUserId: tradeOffers.fromUserId,
                  toUserId: tradeOffers.toUserId,
                  proposedBy: tradeOffers.proposedBy,
                });

              // only the proposer hears that their offer expired
              yield* insertTradeEvents(
                tx,
                offers.map(({ id }) => ({
                  tradeId: id,
                  event: { type: "expired" },
                })),
              );
              yield* insertTradeNotifications(
                tx,
                locked,
                offers.map((offer): TradeNotification => ({
                  type: "offer_expired",
                  userId: proposerId(offer),
                  offerId: offer.id,
                  actorId: null,
                  tokenId: null,
                })),
              );
              return offers.map(({ id }) => id);
            }),
          );
    yield* publishTradeUpdates(expired);
    yield* Effect.logInfo(`Expired ${expired.length} pending offers`);

    const listing = alias(tradeOffers, "listing");
    const closedListing = (offerId: SQLWrapper) =>
      exists(
        db
          .select({ id: tradeOfferItems.id })
          .from(tradeOfferItems)
          .innerJoin(listing, eq(listing.id, tradeOfferItems.listingId))
          .where(
            and(
              eq(tradeOfferItems.offerId, offerId),
              ne(listing.status, "open"),
            ),
          ),
      );
    const dueDecline = yield* db
      .select({
        id: tradeOffers.id,
        fromUserId: tradeOffers.fromUserId,
        toUserId: tradeOffers.toUserId,
      })
      .from(tradeOffers)
      .where(and(pendingOffer, closedListing(tradeOffers.id)))
      .orderBy(asc(tradeOffers.id))
      .limit(BATCH_SIZE);
    const closedOffers =
      dueDecline.length === 0
        ? { declined: [], withdrawn: [] }
        : yield* db.transaction((tx) =>
            Effect.gen(function* () {
              // users, then the offers in id order (docs/locking.md); a listing never reopens, so it needs no lock
              const locked = yield* lockUsers(
                tx,
                dueDecline.flatMap((offer) => [
                  offer.fromUserId,
                  offer.toUserId,
                ]),
              );
              const ids = dueDecline.map((offer) => offer.id);
              yield* tx
                .select({ id: tradeOffers.id })
                .from(tradeOffers)
                .where(inArray(tradeOffers.id, ids))
                .orderBy(asc(tradeOffers.id))
                .for("no key update");

              /**
               * An offer answered since the scan is left alone. The claimer's offers and counters
               * are declined by the listing; the poster's own counters are withdrawn as theirs.
               */
              const end = (
                event: "decline" | "withdraw",
                proposedBy: TradeSide,
              ) => {
                const { from, to } = offerTransition(event);
                return tx
                  .update(tradeOffers)
                  .set({
                    status: to,
                    endedAt: sql`now()`,
                    updatedAt: bumpUpdatedAt,
                  })
                  .where(
                    and(
                      inArray(tradeOffers.id, ids),
                      eq(tradeOffers.status, from),
                      eq(tradeOffers.proposedBy, proposedBy),
                      closedListing(tradeOffers.id),
                    ),
                  )
                  .returning({
                    id: tradeOffers.id,
                    fromUserId: tradeOffers.fromUserId,
                    toUserId: tradeOffers.toUserId,
                    proposedBy: tradeOffers.proposedBy,
                  });
              };
              const offers = yield* end("decline", "to");
              const counters = yield* end("withdraw", "from");

              // the claimer who proposed each offer hears that the listing closed; nobody hears of the poster's counter
              yield* insertTradeEvents(tx, [
                ...offers.map(({ id }): TradeEventRow => ({
                  tradeId: id,
                  event: { type: "declined", by: "listing" },
                })),
                ...counters.map(({ id }): TradeEventRow => ({
                  tradeId: id,
                  event: { type: "withdrawn", by: "from" },
                })),
              ]);
              yield* insertTradeNotifications(
                tx,
                locked,
                offers.map((offer): TradeNotification => ({
                  type: "offer_declined",
                  userId: proposerId(offer),
                  offerId: offer.id,
                  actorId: null,
                  tokenId: null,
                })),
              );
              return {
                declined: offers.map(({ id }) => id),
                withdrawn: counters.map(({ id }) => id),
              };
            }),
          );
    yield* publishTradeUpdates([
      ...closedOffers.declined,
      ...closedOffers.withdrawn,
    ]);
    yield* Effect.logInfo(
      `Declined ${closedOffers.declined.length} pending offers and withdrew ${closedOffers.withdrawn.length} posters' counters on closed listings`,
    );

    const result = yield* db.transaction((tx) =>
      Effect.gen(function* () {
        const [cursor] = yield* tx
          .select({ chainTime: listDrainCursor.chainTime })
          .from(listDrainCursor)
          .where(eq(listDrainCursor.name, DRAIN_CURSOR_NAME))
          .for("share");
        const chainTime = cursor?.chainTime ?? null;
        if (chainTime === null) {
          yield* Effect.logError(
            "No drain watermark yet, so no trade can time out",
          );
          return undefined;
        }
        const lag = Date.now() - chainTime.getTime();
        if (lag > MAX_WATERMARK_LAG) {
          yield* Effect.logError(
            `Drain watermark ${chainTime.toISOString()} is ${Math.round(lag / 1000)}s behind the clock`,
          );
        }

        // the literal kind and status let trade_offers_deadline_idx serve this
        const due = yield* tx
          .select({
            id: tradeOffers.id,
            fromUserId: tradeOffers.fromUserId,
            toUserId: tradeOffers.toUserId,
          })
          .from(tradeOffers)
          .where(
            and(
              sql`${tradeOffers.kind} = 'trade' AND ${tradeOffers.status} = 'accepted'`,
              lte(tradeOffers.deadlineAt, chainTime),
            ),
          )
          .orderBy(asc(tradeOffers.deadlineAt), asc(tradeOffers.id))
          .limit(BATCH_SIZE);
        if (due.length === 0) {
          return {
            chainTime,
            lag,
            tradeIds: [],
            completed: 0,
            disputes: [],
            timedOut: 0,
          };
        }

        const locked = yield* lockUsers(
          tx,
          due.flatMap((trade) => [trade.fromUserId, trade.toUserId]),
        );
        const trades = yield* lockLiveTrades(
          tx,
          due.map((trade) => trade.id),
          and(
            eq(tradeOffers.status, "accepted"),
            lte(tradeOffers.deadlineAt, chainTime),
          ),
        );

        const notifications: TradeNotification[] = [];
        const events: TradeEventRow[] = [];
        const listingIds = new Set<string>();
        let completed = 0;
        const disputes: DisputeAlert[] = [];
        for (const trade of trades) {
          const result = transition(trade.state, { type: "time_out" });
          if (!result.ok) {
            return yield* Effect.die(
              `time out refused on trade ${trade.id}: ${result.reason}`,
            );
          }
          if (result.trade.status === "disputed") {
            const frozen = yield* disputeAtDeadline(tx, trade);
            disputes.push({
              reportId: frozen.reportId,
              tradeId: trade.id,
              reason: "deadline_passed",
              note: null,
              openedBy: null,
              fromUserId: trade.fromUserId,
              toUserId: trade.toUserId,
            });
            events.push(frozen.event);
            notifications.push(...frozen.notifications);
            continue;
          }
          const ended = yield* endTrade(tx, trade, result.trade);
          if (result.trade.status === "completed") completed++;
          events.push(ended.event);
          notifications.push(...ended.notifications);
          for (const id of ended.listingIds) listingIds.add(id);
        }
        /**
         * Each listing closes once its due trades have all ended. Its poster
         * is the trades' `from` party, locked above.
         */
        const closed = yield* closeSpentListings(tx, [...listingIds]);
        yield* insertTradeEvents(tx, events);
        yield* insertTradeNotifications(tx, locked, [
          ...notifications,
          ...closed.notifications,
        ]);

        return {
          chainTime,
          lag,
          tradeIds: trades.map((trade) => trade.id),
          completed,
          disputes,
          timedOut: trades.length - completed - disputes.length,
        };
      }),
    );
    if (result === undefined) return;

    yield* publishTradeUpdates(result.tradeIds);
    yield* Effect.forEach(result.disputes, discord.alertDispute, {
      discard: true,
    });
    yield* Effect.logInfo(
      `Timed out ${result.timedOut} trades, disputed ${result.disputes.length} and completed ${result.completed} at watermark ${result.chainTime.toISOString()} (${Math.round(result.lag / 1000)}s behind the clock)`,
    );
  }),
} satisfies ScheduledTask;
