import {
  cosmoAccounts,
  tradeFeedback,
  tradeOfferItems,
  user,
  userFeedbackStats,
} from "@apollo/database/web/schema";
import { ratedRole } from "@apollo/trades/feedback";
import {
  and,
  desc,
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
import { summedPercentPositive } from "./feedback.server";
import { toPartyName } from "./trades/trade-view.server";

/**
 * The addresses whose ratings count towards an address's feedback page:
 * every address linked by the user who links it now, or the address alone
 * when nobody does, as a CTE so each read stays one statement. Only for a
 * profile, whose subject is the address; a named user's badge sums their own
 * links (readUserReps()). The union is raw SQL because Drizzle has no select
 * without a from.
 */
function feedbackPool(address: string) {
  const rated = alias(cosmoAccounts, "rated");
  return db
    .$with("pool", { address: cosmoAccounts.address })
    .as(
      sql`${db
        .select({ address: cosmoAccounts.address })
        .from(rated)
        .innerJoin(cosmoAccounts, eq(cosmoAccounts.userId, rated.userId))
        .where(eq(rated.address, address))} union select ${address}::citext`,
    );
}

/**
 * An address's feedback summary for its feedback page, in one statement over
 * the visible ratings and the stats rows of its pool (feedbackPool()), so
 * every profile of one user reads the same totals. Nothing in it depends on
 * the viewer.
 */
export async function readFeedbackSummary(
  address: string,
): Promise<FeedbackSummary> {
  const pool = feedbackPool(address);
  const pooled = db.select({ address: pool.address }).from(pool);
  const { rating, role } = tradeFeedback;
  const count = (filter: SQL) =>
    sql<number>`count(*) filter (where ${filter})::int`.mapWith(Number);
  const ratings = db
    .select({
      total: sql<number>`count(*)::int`.mapWith(Number).as("total"),
      positive: count(eq(rating, "positive")).as("positive"),
      neutral: count(eq(rating, "neutral")).as("neutral"),
      negative: count(eq(rating, "negative")).as("negative"),
      // the stored role is the rater's, the inverse of the one rated in
      buyer: count(eq(role, ratedRole("buyer"))).as("buyer"),
      seller: count(eq(role, ratedRole("seller"))).as("seller"),
      trader: count(eq(role, ratedRole("trader"))).as("trader"),
      firstAt: min(tradeFeedback.createdAt).as("first_at"),
    })
    .from(tradeFeedback)
    .where(
      and(
        inArray(tradeFeedback.toAddress, pooled),
        isNull(tradeFeedback.removedAt),
      ),
    )
    .as("ratings");
  // the score and the share are the summed stats rows', of scored ratings alone
  const stats = db
    .select({
      score: sql<number>`coalesce(sum(${userFeedbackStats.score}), 0)::int`
        .mapWith(Number)
        .as("score"),
      percent: summedPercentPositive.as("percent"),
    })
    .from(userFeedbackStats)
    .where(inArray(userFeedbackStats.address, pooled))
    .as("stats");

  const [row] = await db.with(pool).select().from(ratings).crossJoin(stats);
  if (row === undefined) throw new Error("aggregate without a row");
  const { ratings: totals } = row;

  return {
    total: totals.total,
    score: row.stats.score,
    percent: row.stats.percent,
    counts: {
      positive: totals.positive,
      neutral: totals.neutral,
      negative: totals.negative,
    },
    roles: {
      buyer: totals.buyer,
      seller: totals.seller,
      trader: totals.trader,
    },
    isNew: feedbackReadsNew(totals.total, totals.firstAt, new Date()),
  };
}

const FEEDBACK_PAGE_SIZE = 20;

/**
 * One page of the visible feedback of an address's pool (feedbackPool()),
 * newest first, keyset-paged on (created_at, id). Each pooled address reads
 * at most a page through its profile index, laterally, and the outer order
 * and limit merge them, so the pages of a user rated at several addresses
 * interleave without repeats or gaps. Removed ratings never show here, not
 * even to the address's owner. Each rating comes with its rater's name and
 * their score summed over the accounts they link now, the listing its trade
 * came from, and, when the pool holds more than one address, the account it
 * was for.
 */
export async function readFeedbackEntries(
  data: z.infer<typeof feedbackEntriesInputSchema>,
): Promise<FeedbackEntriesPage> {
  const { cursor } = data;
  const pool = feedbackPool(data.address);
  const cursorRow = alias(tradeFeedback, "cursor_row");
  const entry = db
    .select({
      id: tradeFeedback.id,
      tradeId: tradeFeedback.tradeId,
      rating: tradeFeedback.rating,
      comment: tradeFeedback.comment,
      role: tradeFeedback.role,
      scored: tradeFeedback.scored,
      createdAt: tradeFeedback.createdAt,
      fromUserId: tradeFeedback.fromUserId,
      toUserId: tradeFeedback.toUserId,
      fromAddress: tradeFeedback.fromAddress,
      toAddress: tradeFeedback.toAddress,
    })
    .from(tradeFeedback)
    .where(
      and(
        eq(tradeFeedback.toAddress, pool.address),
        isNull(tradeFeedback.removedAt),
        // the stored role is the rater's, the inverse of the one rated in
        data.role === "all"
          ? undefined
          : eq(tradeFeedback.role, ratedRole(data.role)),
        data.rating === "all"
          ? undefined
          : eq(tradeFeedback.rating, data.rating),
        cursor === undefined
          ? undefined
          : sql`(${tradeFeedback.createdAt}, ${tradeFeedback.id}) < (${db
              .select({ createdAt: cursorRow.createdAt, id: cursorRow.id })
              .from(cursorRow)
              .where(eq(cursorRow.id, cursor))})`,
      ),
    )
    .orderBy(desc(tradeFeedback.createdAt), desc(tradeFeedback.id))
    .limit(FEEDBACK_PAGE_SIZE + 1)
    .as("entry");
  // the rater's score over the accounts they link now, as readUserReps() sums it
  const raterLinks = alias(cosmoAccounts, "rater_links");
  const raterRep = db
    .select({
      score: sql<number>`coalesce(sum(${userFeedbackStats.score}), 0)::int`
        .mapWith(Number)
        .as("score"),
    })
    .from(raterLinks)
    .innerJoin(
      userFeedbackStats,
      eq(userFeedbackStats.address, raterLinks.address),
    )
    .where(eq(raterLinks.userId, entry.fromUserId))
    .as("rater_rep");
  const fromCosmo = alias(cosmoAccounts, "from_cosmo");
  const toCosmo = alias(cosmoAccounts, "to_cosmo");

  const rows = await db
    .with(pool)
    .select({
      id: entry.id,
      rating: entry.rating,
      comment: entry.comment,
      role: entry.role,
      scored: entry.scored,
      createdAt: entry.createdAt,
      fromUserId: entry.fromUserId,
      toUserId: entry.toUserId,
      fromUser: user,
      fromUsername: fromCosmo.username,
      toUsername: toCosmo.username,
      raterScore: raterRep.score,
      // the listing the trade was claimed from, which its listing items name
      listingId: sql<string | null>`(${db
        .select({ listingId: tradeOfferItems.listingId })
        .from(tradeOfferItems)
        .where(
          and(
            eq(tradeOfferItems.offerId, entry.tradeId),
            isNotNull(tradeOfferItems.listingId),
          ),
        )
        .limit(1)})`,
      poolSize: sql<number>`(select count(*)::int from ${pool})`.mapWith(
        Number,
      ),
    })
    .from(pool)
    .crossJoinLateral(entry)
    .leftJoin(user, eq(user.id, entry.fromUserId))
    .leftJoin(fromCosmo, eq(fromCosmo.address, entry.fromAddress))
    .leftJoin(toCosmo, eq(toCosmo.address, entry.toAddress))
    .crossJoinLateral(raterRep)
    .orderBy(desc(entry.createdAt), desc(entry.id))
    .limit(FEEDBACK_PAGE_SIZE + 1);
  const page = rows.slice(0, FEEDBACK_PAGE_SIZE);

  return {
    rows: page.map((row) => {
      const rater = toPartyName(
        row.fromUserId,
        row.fromUser,
        row.fromUsername === null ? null : { username: row.fromUsername },
      );
      return {
        id: row.id,
        rating: row.rating,
        comment: row.comment,
        role: ratedRole(row.role),
        scored: row.scored,
        createdAt: row.createdAt,
        rater: {
          ...rater,
          score: rater.user === null ? null : row.raterScore,
        },
        ratedUserId: row.toUserId,
        account: row.poolSize > 1 ? row.toUsername : null,
        listingId: row.listingId,
      };
    }),
    nextCursor: rows.length > page.length ? page.at(-1)?.id : undefined,
  };
}
