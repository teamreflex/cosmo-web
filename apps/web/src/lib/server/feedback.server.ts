import { cosmoAccounts, userFeedbackStats } from "@apollo/database/web/schema";
import type {
  FeedbackRating,
  UserFeedbackStats,
} from "@apollo/database/web/types";
import { eq, inArray, sql } from "drizzle-orm";
import { alias, type AnyPgColumn } from "drizzle-orm/pg-core";
import { ExpectedError } from "../universal/errors/expected";
import type { FeedbackErrorCode } from "../universal/errors/feedback";
import { db, type WebTx } from "./db";

export function refuseFeedback(code: FeedbackErrorCode): never {
  throw new ExpectedError(code);
}

/**
 * The addresses whose ratings count towards an address's feedback page:
 * every address linked by the user who links it now, or the address alone
 * when nobody does. Only for a profile, whose subject is the address; a
 * named user's badge sums their own links (readUserReps()).
 */
export async function feedbackPool(address: string) {
  const rated = alias(cosmoAccounts, "rated");
  const linked = await db
    .select({ address: cosmoAccounts.address })
    .from(rated)
    .innerJoin(cosmoAccounts, eq(cosmoAccounts.userId, rated.userId))
    .where(eq(rated.address, address));
  return linked.length > 0 ? linked.map((row) => row.address) : [address];
}

// a user's stats, summed over the addresses they link as one stats row
export type UserFeedbackTotals = Pick<
  UserFeedbackStats,
  "positive" | "neutral" | "negative" | "score" | "percentPositive"
>;

/**
 * The feedback of every user a page names, each summed over the addresses
 * they link now, in one grouped statement read after the page's rows, keyed
 * by user id. The share positive is taken from the summed counts. A user
 * with no scored rating on a linked address, or no link at all, is missing.
 */
export async function readUserReps(
  userIds: readonly string[],
): Promise<ReadonlyMap<string, UserFeedbackTotals>> {
  if (userIds.length === 0) return new Map();
  const { positive, neutral, negative, score } = userFeedbackStats;
  const total = (column: AnyPgColumn) =>
    sql<number>`sum(${column})::int`.mapWith(Number);

  const rows = await db
    .select({
      userId: sql<string>`${cosmoAccounts.userId}`,
      positive: total(positive),
      neutral: total(neutral),
      negative: total(negative),
      score: total(score),
      percentPositive: sql<
        number | null
      >`sum(${positive})::float8 / nullif(sum(${positive} + ${negative}), 0)`,
    })
    .from(cosmoAccounts)
    .innerJoin(
      userFeedbackStats,
      eq(userFeedbackStats.address, cosmoAccounts.address),
    )
    .where(inArray(cosmoAccounts.userId, [...new Set(userIds)]))
    .groupBy(cosmoAccounts.userId);
  return new Map(rows.map(({ userId, ...stats }) => [userId, stats]));
}

/**
 * Adds a scored rating to its address's stats, or takes one away with
 * `by: -1` when a moderator removes it, inserting the row on the address's
 * first scored rating. One atomic upsert, so concurrent ratings of the same
 * address queue on its row rather than overwrite each other. The inserted
 * row never holds the -1, since Postgres checks the `>= 0` constraints on it
 * before it finds the conflict.
 */
export async function addFeedbackStats(
  tx: WebTx,
  {
    address,
    rating,
    by,
  }: { address: string; rating: FeedbackRating; by: 1 | -1 },
) {
  const delta = (column: FeedbackRating) => (column === rating ? by : 0);
  const add = (column: FeedbackRating) =>
    sql`${userFeedbackStats[column]} + ${delta(column)}`;
  await tx
    .insert(userFeedbackStats)
    .values({
      address,
      positive: Math.max(delta("positive"), 0),
      neutral: Math.max(delta("neutral"), 0),
      negative: Math.max(delta("negative"), 0),
    })
    .onConflictDoUpdate({
      target: userFeedbackStats.address,
      set: {
        positive: add("positive"),
        neutral: add("neutral"),
        negative: add("negative"),
      },
    });
}
