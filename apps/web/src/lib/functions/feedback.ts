import { getCosmoLinks } from "@/lib/server/cosmo-accounts.server";
import { db } from "@/lib/server/db";
import {
  readFeedbackEntries,
  readFeedbackSummary,
} from "@/lib/server/feedback-page.server";
import { addFeedbackStats, refuseFeedback } from "@/lib/server/feedback.server";
import {
  authenticatedMiddleware,
  staffMiddleware,
} from "@/lib/server/middlewares";
import { consumeRateLimit } from "@/lib/server/rate-limit.server";
import { resolveTargetReports } from "@/lib/server/reports.server";
import { recordStaffAudit } from "@/lib/server/staff-audit.server";
import { publishTradeUpdates } from "@/lib/server/trade-events.server";
import {
  insertTradeEvent,
  lockPartyTrade,
  notifyUsers,
  partyTrade,
  refuseTrade,
} from "@/lib/server/trades/trade.server";
import {
  feedbackEntriesInputSchema,
  feedbackSummaryInputSchema,
  leaveFeedbackSchema,
  removeFeedbackSchema,
} from "@/lib/universal/schema/feedback";
import { tradeFeedback, tradeOffers } from "@apollo/database/web/schema";
import {
  feedbackOpening,
  feedbackRole,
  feedbackScored,
} from "@apollo/trades/feedback";
import { otherSide } from "@apollo/trades/lifecycle";
import { isEqual } from "@apollo/util";
import { createServerFn } from "@tanstack/react-start";
import { and, eq, isNull, sql } from "drizzle-orm";

/**
 * Rate the other party of a trade the caller is part of, once, while the
 * trade is eligible and its window is open. The rating shows straight away:
 * a scored one updates the rated address's stats, and the rated party is
 * notified, in the same transaction.
 */
export const $leaveFeedback = createServerFn({ method: "POST" })
  .validator(leaveFeedbackSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    const userId = context.session.user.id;
    await consumeRateLimit({
      key: `feedback:${userId}`,
      limit: 10,
      window: "10 minutes",
    });

    const parties = await partyTrade(userId, data.tradeId);
    await db.transaction(async (tx) => {
      const { users, trade, by } = await lockPartyTrade(
        tx,
        userId,
        data.tradeId,
        parties,
      );
      const other = otherSide(by);
      const counterpartId =
        other === "from" ? trade.fromUserId : trade.toUserId;
      const opening = feedbackOpening({
        state: trade.state,
        endedAt: trade.endedAt,
        now: trade.now,
        counterpartExists: users.some(({ id }) => id === counterpartId),
      });
      if (opening.status === "closed") {
        refuseFeedback("feedback_window_closed");
      }
      if (opening.status !== "open") refuseFeedback("feedback_not_eligible");
      if (trade.toAddress === null) {
        throw new Error("trade without a claimer address");
      }

      const addresses = { from: trade.fromAddress, to: trade.toAddress };
      const scored = feedbackScored(trade.state);
      const [left] = await tx
        .insert(tradeFeedback)
        .values({
          tradeId: trade.id,
          fromUserId: userId,
          toUserId: counterpartId,
          fromAddress: addresses[by],
          toAddress: addresses[other],
          raterSide: by,
          role: feedbackRole(trade.state.items, by),
          rating: data.rating,
          comment: data.comment,
          scored,
        })
        .onConflictDoNothing()
        .returning({ id: tradeFeedback.id });
      if (!left) refuseFeedback("feedback_already_left");

      if (scored) {
        await addFeedbackStats(tx, {
          address: addresses[other],
          rating: data.rating,
          by: 1,
        });
      }
      await notifyUsers(
        tx,
        users.filter(({ id }) => id === counterpartId),
        {
          type: "feedback_received",
          offerId: trade.id,
          actorId: userId,
          tokenId: null,
        },
      );
    });
  });

/**
 * Remove a rating as a moderator, for good. A rating the caller left or
 * received, by user id or by the COSMO address they link now, is refused
 * as their own; one that doesn't exist answers as not found.
 */
export const $removeFeedback = createServerFn({ method: "POST" })
  .middleware([staffMiddleware({ feedback: ["remove"] })])
  .validator(removeFeedbackSchema)
  .handler(async ({ data, context }) => {
    const staffId = context.session.user.id;
    await consumeRateLimit({
      key: `feedback-remove:${staffId}`,
      limit: 30,
      window: "10 minutes",
    });

    const target = await db.query.tradeFeedback.findFirst({
      where: { id: data.feedbackId },
      columns: {
        tradeId: true,
        fromUserId: true,
        toUserId: true,
        fromAddress: true,
        toAddress: true,
      },
    });
    if (!target) refuseFeedback("feedback_not_found");
    const links = await getCosmoLinks(db, staffId);
    // by address too, which a rating keeps after its party's account is deleted and relinked
    if (
      target.fromUserId === staffId ||
      target.toUserId === staffId ||
      links.some(
        (link) =>
          isEqual(target.fromAddress, link.address) ||
          isEqual(target.toAddress, link.address),
      )
    ) {
      refuseTrade("trade_own");
    }

    const { feedbackId, reportId } = data;
    const { tradeId } = target;
    /**
     * The trade is locked first, as the lock order puts trades before their
     * ratings. The removed rating stops counting towards its address's
     * stats, posts a staff event in the trade, is audited against the report
     * it was taken from, and resolves every open report on it. A rating
     * already removed answers as not found.
     */
    await db.transaction(async (tx) => {
      await tx
        .select({ id: tradeOffers.id })
        .from(tradeOffers)
        .where(eq(tradeOffers.id, tradeId))
        .for("no key update");

      const [removed] = await tx
        .update(tradeFeedback)
        .set({ removedAt: sql`now()` })
        .where(
          and(
            eq(tradeFeedback.id, feedbackId),
            isNull(tradeFeedback.removedAt),
          ),
        )
        .returning({
          toAddress: tradeFeedback.toAddress,
          raterSide: tradeFeedback.raterSide,
          rating: tradeFeedback.rating,
          scored: tradeFeedback.scored,
        });
      if (!removed) refuseFeedback("feedback_not_found");

      if (removed.scored) {
        await addFeedbackStats(tx, {
          address: removed.toAddress,
          rating: removed.rating,
          by: -1,
        });
      }
      await insertTradeEvent(tx, tradeId, {
        type: "feedback_removed",
        side: removed.raterSide,
      });

      const linkedReport =
        reportId === undefined
          ? undefined
          : await tx.query.reports.findFirst({
              where: {
                id: reportId,
                targetType: "feedback",
                targetId: feedbackId,
              },
              columns: { id: true },
            });
      await recordStaffAudit(tx, {
        staffId,
        action: "feedback:remove",
        feedbackId,
        reportId: linkedReport?.id ?? null,
        detail: { kind: "feedback", tradeId },
      });
      await resolveTargetReports(tx, staffId, "feedback", feedbackId);
    });
    await publishTradeUpdates([tradeId]);
  });

/**
 * An address's feedback summary for its feedback page, summed over every
 * account its user links (readFeedbackSummary()). Anyone may read it.
 */
export const $fetchFeedbackSummary = createServerFn({ method: "GET" })
  .validator(feedbackSummaryInputSchema)
  .handler(({ data }) => readFeedbackSummary(data.address));

/**
 * One page of the feedback an address's user received across their
 * accounts (readFeedbackEntries()). Anyone may read it.
 */
export const $fetchFeedbackEntries = createServerFn({ method: "GET" })
  .validator(feedbackEntriesInputSchema)
  .handler(({ data }) => readFeedbackEntries(data));
