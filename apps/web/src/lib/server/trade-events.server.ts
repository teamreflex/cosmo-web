import { redis } from "@/lib/server/cache.server";
import { TRADE_EVENTS_CHANNEL, tradeUpdateMessage } from "@apollo/trades/events";
import { captureException } from "@sentry/bun";

/**
 * Announce trades whose rows changed on the `trade-events` channel, once the
 * transaction that changed them has committed. A Redis failure is reported
 * instead of thrown: the change is saved, and a client retry would repeat it,
 * sending a direct offer twice.
 */
export async function publishTradeUpdates(tradeIds: readonly string[]) {
  await Promise.all(
    tradeIds.map((tradeId) => redis.publish(TRADE_EVENTS_CHANNEL, tradeUpdateMessage(tradeId))),
  ).catch(captureException);
}
