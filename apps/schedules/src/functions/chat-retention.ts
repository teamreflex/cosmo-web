import { tradeMessages, tradeOffers } from "@apollo/database/web/schema";
import { DatabaseWeb } from "@apollo/services/database-web";
import { CHAT_RETENTION_DAYS } from "@apollo/trades/timers";
import { and, eq, sql } from "drizzle-orm";
import { Effect } from "effect";
import type { ScheduledTask } from "../task";

/**
 * Blanks chat message bodies CHAT_RETENTION_DAYS after their trade ended. Events stay,
 * and so do reported messages' own copies (`report_messages`). A run reads the
 * messages that still have a body, never the ones earlier runs blanked.
 */
export const chatRetentionTask = {
  name: "chat-retention",
  cron: "15 * * * *",
  effect: Effect.gen(function* () {
    const db = yield* DatabaseWeb;
    // looked up for each message, because a join reads every trade that ever ended
    const endedAt = db
      .select({ endedAt: tradeOffers.endedAt })
      .from(tradeOffers)
      .where(eq(tradeOffers.id, tradeMessages.tradeId));
    const blanked = yield* db
      .update(tradeMessages)
      .set({ body: null })
      .where(
        and(
          // literal, to match the predicate of `trade_messages_body_idx`
          sql`${tradeMessages.kind} = 'text' and ${tradeMessages.body} is not null`,
          sql`(${endedAt}) < now() - make_interval(days => ${CHAT_RETENTION_DAYS})`,
        ),
      )
      .returning({ id: tradeMessages.id });
    if (blanked.length > 0) {
      yield* Effect.logInfo(`chat-retention blanked ${blanked.length} messages`);
    }
  }),
} satisfies ScheduledTask;
