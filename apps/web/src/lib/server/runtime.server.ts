import { env } from "@/lib/env/server";
import { TradeNotificationsQueue } from "@apollo/queue";
import { BunRedis } from "@effect/platform-bun";
import { Layer, ManagedRuntime } from "effect";
import { RateLimiter } from "effect/persistence";

/**
 * Shared Effect runtime for server-side services.
 */
export const Runtime = ManagedRuntime.make(
  Layer.mergeAll(
    RateLimiter.layer.pipe(Layer.provide(RateLimiter.layerStoreRedis())),
    TradeNotificationsQueue.layer,
  ).pipe(Layer.provide(BunRedis.layer({ url: env.REDIS_URL, maxRetries: 100 }))),
);
