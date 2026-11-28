import {
  tradeFeedback,
  tradeOfferItems,
  userFeedbackStats,
} from "@apollo/database/web/schema";
import { ratedRole } from "@apollo/trades/feedback";
import {
  and,
  EmptyFilter,
  eq,
  inArray,
  isNotNull,
  isNull,
  min,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type * as z from "zod";
import {
  type FeedbackEntriesPage,
  feedbackReadsNew,
  type FeedbackSummary,
} from "../universal/feedback";
import type { feedbackEntriesInputSchema } from "../universal/schema/feedback";
import { db } from "./db";
import { feedbackPool, readUserReps } from "./feedback.server";
import { toPartyName } from "./trades/trade-view.server";

/**
 * An address's feedback summary for its feedback page, in one pass over the
 * visible ratings of its pool (feedbackPool()), so every profile of one user
 * reads the same totals. Nothing in it depends on the viewer.
 */
export async function readFeedbackSummary(
  address: string,
): Promise<FeedbackSummary> {
  const pool = await feedbackPool(address);
  const { rating, role } = tradeFeedback;
  const count = (filter: SQL) =>
    sql<number>`count(*) filter (where ${filter})::int`.mapWith(Number);
  // the score and the share are the summed stats rows', of scored ratings alone
  const stats = (value: SQL) =>
    db
      .select({ value })
      .from(userFeedbackStats)
      .where(inArray(userFeedbackStats.address, pool));
  const { positive, negative, score } = userFeedbackStats;

  const [row] = await db
    .select({
      total: sql<number>`count(*)::int`.mapWith(Number),
      positive: count(eq(rating, "positive")),
      neutral: count(eq(rating, "neutral")),
      negative: count(eq(rating, "negative")),
      score:
        sql<number>`coalesce((${stats(sql`sum(${score})`)}), 0)::int`.mapWith(
          Number,
        ),
      percent: sql<number | null>`(${stats(
        sql`sum(${positive})::float8 / nullif(sum(${positive} + ${negative}), 0)`,
      )})`,
      // the stored role is the rater's, the inverse of the one rated in
      buyer: count(eq(role, ratedRole("buyer"))),
      seller: count(eq(role, ratedRole("seller"))),
      trader: count(eq(role, ratedRole("trader"))),
      firstAt: min(tradeFeedback.createdAt),
    })
    .from(tradeFeedback)
    .where(
      and(
        inArray(tradeFeedback.toAddress, pool),
        isNull(tradeFeedback.removedAt),
      ),
    );
  if (row === undefined) throw new Error("aggregate without a row");

  return {
    total: row.total,
    score: row.score,
    percent: row.percent,
    counts: {
      positive: row.positive,
      neutral: row.neutral,
      negative: row.negative,
    },
    roles: { buyer: row.buyer, seller: row.seller, trader: row.trader },
    isNew: feedbackReadsNew(row.total, row.firstAt, new Date()),
  };
}

const FEEDBACK_PAGE_SIZE = 20;

/**
 * One page of the visible feedback of an address's pool (feedbackPool()),
 * newest first, keyset-paged on (created_at, id) through the profile index
 * of each pooled address, so the pages of a user rated at several addresses
 * interleave without repeats or gaps. Removed ratings never show here, not
 * even to the address's owner. Each rating comes with its rater's name and
 * their score over the accounts they link now (readUserReps()), the listing
 * its trade came from, and, when the pool holds more than one address, the
 * account it was for.
 */
export async function readFeedbackEntries(
  data: z.infer<typeof feedbackEntriesInputSchema>,
): Promise<FeedbackEntriesPage> {
  const { cursor } = data;
  const pool = await feedbackPool(data.address);
  const cursorRow = alias(tradeFeedback, "cursor_row");
  const rows = await db.query.tradeFeedback.findMany({
    where: {
      toAddress: { in: pool },
      removedAt: { isNull: true },
      // the stored role is the rater's, the inverse of the one rated in
      role: data.role === "all" ? EmptyFilter : ratedRole(data.role),
      rating: data.rating === "all" ? EmptyFilter : data.rating,
      RAW:
        cursor === undefined
          ? EmptyFilter
          : (t) =>
              sql`(${t.createdAt}, ${t.id}) < (${db
                .select({ createdAt: cursorRow.createdAt, id: cursorRow.id })
                .from(cursorRow)
                .where(eq(cursorRow.id, cursor))})`,
    },
    columns: {
      id: true,
      rating: true,
      comment: true,
      role: true,
      scored: true,
      createdAt: true,
      fromUserId: true,
      toUserId: true,
      fromAddress: true,
    },
    extras: {
      // the listing the trade was claimed from, which its listing items name
      listingId: (t) =>
        sql<string | null>`(${db
          .select({ listingId: tradeOfferItems.listingId })
          .from(tradeOfferItems)
          .where(
            and(
              eq(tradeOfferItems.offerId, t.tradeId),
              isNotNull(tradeOfferItems.listingId),
            ),
          )
          .limit(1)})`,
    },
    with: {
      fromUser: true,
      fromCosmo: { columns: { username: true } },
      toCosmo: { columns: { username: true } },
    },
    orderBy: { createdAt: "desc", id: "desc" },
    limit: FEEDBACK_PAGE_SIZE + 1,
  });
  const page = rows.slice(0, FEEDBACK_PAGE_SIZE);
  const reps = await readUserReps(page.flatMap((row) => row.fromUserId ?? []));

  return {
    rows: page.map((row) => {
      const rater = toPartyName(row.fromUserId, row.fromUser, row.fromCosmo);
      return {
        id: row.id,
        rating: row.rating,
        comment: row.comment,
        role: ratedRole(row.role),
        scored: row.scored,
        createdAt: row.createdAt,
        rater: {
          ...rater,
          score:
            rater.user === null ? null : (reps.get(rater.user.id)?.score ?? 0),
        },
        ratedUserId: row.toUserId,
        account: pool.length > 1 ? (row.toCosmo?.username ?? null) : null,
        listingId: row.listingId,
      };
    }),
    nextCursor: rows.length > page.length ? page.at(-1)?.id : undefined,
  };
}
