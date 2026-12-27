import type { DatabaseWeb } from "@apollo/services/database-web";
import { Cron, Duration, Effect, Schedule } from "effect";
import type { HttpClient } from "effect/http";
import type { Redis } from "effect/persistence";
import type { Chain } from "./chain";
import type { DatabaseIndexer } from "./db-indexer";
import type { Discord } from "./discord";
import type { Exchangerate } from "./exchangerate";
import { applySerialConfirmationsTask } from "./functions/apply-serial-confirmations";
import { chatRetentionTask } from "./functions/chat-retention";
import { clearObjektStatsTask } from "./functions/clear-objekt-stats";
import { decideReprintsTask } from "./functions/decide-reprints";
import { drainOutboxTask } from "./functions/drain-outbox";
import { recomputeSerialsTask } from "./functions/recompute-serials";
import { sendNotificationEmailsTask } from "./functions/send-notification-emails";
import { syncCollectionPriceStatsTask } from "./functions/sync-collection-price-stats";
import { syncFxRatesTask } from "./functions/sync-fx-rates";
import { syncGravitiesTask } from "./functions/sync-gravities";
import { syncMarketStatsTask } from "./functions/sync-market-stats";
import { syncMembersTask } from "./functions/sync-members";
import { syncProcessorHeadTask } from "./functions/sync-processor-head";
import { syncTypesenseTask } from "./functions/sync-typesense";
import { tradeTimersTask } from "./functions/trade-timers";
import type { Mailer } from "./mailer";
import type { MarketSync } from "./market-sync";
import type { ProxiedToken } from "./proxied-token";
import type { Typesense } from "./typesense";

export interface ScheduledTask<TSuccess = void, TFailure = unknown> {
  name: string;
  cron: string;
  timezone?: string;
  runAtBoot?: boolean;
  effect: Effect.Effect<
    TSuccess,
    TFailure,
    | Redis.Redis
    | DatabaseWeb
    | DatabaseIndexer
    | ProxiedToken
    | Exchangerate
    | Mailer
    | Discord
    | HttpClient.HttpClient
    | Chain
    | Typesense
    | MarketSync
  >;
}

export const SCHEDULED_TASKS: ScheduledTask[] = [
  clearObjektStatsTask,
  syncGravitiesTask,
  drainOutboxTask,
  tradeTimersTask,
  sendNotificationEmailsTask,
  syncFxRatesTask,
  syncCollectionPriceStatsTask,
  syncMembersTask,
  syncMarketStatsTask,
  recomputeSerialsTask,
  applySerialConfirmationsTask,
  chatRetentionTask,
  syncProcessorHeadTask,
  syncTypesenseTask,
  decideReprintsTask,
];

/**
 * Wraps a scheduled task with resilient error handling:
 * - Retries individual executions with exponential backoff (max 3 retries)
 * - Failures (errors and defects) are logged with their cause, then the task
 *   waits for the next cron tick — the repeat schedule never ends
 * - Effect.repeat runs the effect once immediately, so a task executes at
 *   boot before settling into its cron cadence, unless `runAtBoot` is false,
 *   where Effect.schedule waits for the first cron tick
 */
export const createResilientTask = Effect.fn("createResilientTask")(function* (
  task: ScheduledTask,
) {
  const cron = Cron.parseUnsafe(task.cron, task.timezone ?? "UTC");
  const schedule = Schedule.cron(cron);

  yield* Effect.logInfo(`Starting task: ${task.name}`);

  const run = task.effect.pipe(
    Effect.retry({
      schedule: Schedule.exponential(Duration.seconds(1)),
      times: 3,
    }),
    Effect.catchCause((cause) => Effect.logError(`Task ${task.name} failed`, cause)),
  );

  return yield* Effect.forkChild(
    task.runAtBoot === false ? Effect.schedule(run, schedule) : Effect.repeat(run, schedule),
  );
});
