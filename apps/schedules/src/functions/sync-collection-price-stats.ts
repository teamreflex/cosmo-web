import {
  collectionPriceHistory,
  collectionPriceStats,
  fxRates,
  objektListEntries,
  objektLists,
} from "@apollo/database/web/schema";
import { DatabaseWeb } from "@apollo/services/database-web";
import {
  and,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  lte,
  notExists,
  sql,
} from "drizzle-orm";
import { integer, pgTable, real, varchar } from "drizzle-orm/pg-core";
import { Effect } from "effect";
import type { ScheduledTask } from "../task";

/**
 * Collections written per statement.
 * One statement for all of them runs for hundreds of milliseconds.
 */
const WRITE_BATCH = 500;

/**
 * The run's prices, in a temporary table its transaction drops on commit.
 * `position` numbers them from 1 in collection order, so a batch writes neighbouring index entries.
 */
const priceSnapshot = pgTable("collection_price_snapshot", {
  position: integer("position").notNull(),
  collectionId: varchar("collection_id", { length: 36 }).notNull(),
  medianPriceUsd: real("median_price_usd").notNull(),
  listingCount: integer("listing_count").notNull(),
  minPriceUsd: real("min_price_usd").notNull(),
  maxPriceUsd: real("max_price_usd").notNull(),
});

/**
 * Recompute per-collection USD median prices from priced entries across every
 * objekt list, upserting into `collection_price_stats` and copying them into
 * `collection_price_history` under today's UTC date. Collections that no
 * longer have any priced listings are then evicted from both, so the last run
 * of the day is the day's snapshot.
 */
export const syncCollectionPriceStatsTask = {
  name: "sync-collection-price-stats",
  cron: "0 */4 * * *",
  effect: Effect.gen(function* () {
    const db = yield* DatabaseWeb;

    // if FX rates are empty, skip this run instead of evicting
    // every row in collection_price_stats. protects against a long FX outage.
    const [anyRate] = yield* db
      .select({ currency: fxRates.currency })
      .from(fxRates)
      .limit(1);

    if (anyRate === undefined) {
      yield* Effect.logWarning("Skipping price stats: fx_rates is empty");
      return;
    }

    const today = sql<string>`(now() at time zone 'utc')::date`;

    yield* db.transaction((tx) =>
      Effect.gen(function* () {
        // one index probe per list currency, rather than reading the whole rate history
        const rate = tx
          .select({ rateToUsd: fxRates.rateToUsd })
          .from(fxRates)
          .where(eq(fxRates.currency, objektLists.currency))
          .orderBy(desc(fxRates.date))
          .limit(1)
          .as("rate");

        const priced = tx.$with("priced").as(
          tx
            .select({
              collectionId: objektListEntries.collectionId,
              priceUsd:
                sql<number>`(${objektListEntries.price} * ${rate.rateToUsd})::real`.as(
                  "price_usd",
                ),
            })
            .from(objektListEntries)
            .innerJoin(
              objektLists,
              eq(objektLists.id, objektListEntries.objektListId),
            )
            .crossJoinLateral(rate)
            .where(
              and(
                isNotNull(objektListEntries.price),
                isNotNull(objektListEntries.tokenId),
                isNotNull(objektLists.currency),
              ),
            ),
        );

        const agg = tx.$with("agg").as(
          tx
            .select({
              collectionId: priced.collectionId,
              medianPriceUsd:
                sql<number>`(percentile_cont(0.5) within group (order by ${priced.priceUsd}))::real`.as(
                  "median_price_usd",
                ),
              listingCount: count().as("listing_count"),
              minPriceUsd: sql<number>`min(${priced.priceUsd})::real`.as(
                "min_price_usd",
              ),
              maxPriceUsd: sql<number>`max(${priced.priceUsd})::real`.as(
                "max_price_usd",
              ),
            })
            .from(priced)
            .groupBy(priced.collectionId),
        );

        const prices = tx
          .with(priced, agg)
          .select({
            position:
              sql<number>`(row_number() over (order by ${agg.collectionId}))::int`.as(
                "position",
              ),
            collectionId: agg.collectionId,
            medianPriceUsd: agg.medianPriceUsd,
            listingCount: agg.listingCount,
            minPriceUsd: agg.minPriceUsd,
            maxPriceUsd: agg.maxPriceUsd,
          })
          .from(agg);

        yield* tx.execute(
          sql`create temporary table ${priceSnapshot} on commit drop as ${prices}`,
        );

        const [snapshot] = yield* tx
          .select({ collections: count() })
          .from(priceSnapshot);

        for (
          let written = 0;
          written < (snapshot?.collections ?? 0);
          written += WRITE_BATCH
        ) {
          const batch = and(
            gt(priceSnapshot.position, written),
            lte(priceSnapshot.position, written + WRITE_BATCH),
          );

          yield* tx
            .insert(collectionPriceStats)
            .select(
              tx
                .select({
                  collectionId: priceSnapshot.collectionId,
                  medianPriceUsd: priceSnapshot.medianPriceUsd,
                  listingCount: priceSnapshot.listingCount,
                  minPriceUsd: priceSnapshot.minPriceUsd,
                  maxPriceUsd: priceSnapshot.maxPriceUsd,
                  updatedAt: sql<Date>`now()`.as("updated_at"),
                })
                .from(priceSnapshot)
                .where(batch),
            )
            .onConflictDoUpdate({
              target: collectionPriceStats.collectionId,
              set: {
                medianPriceUsd: sql`excluded.median_price_usd`,
                listingCount: sql`excluded.listing_count`,
                minPriceUsd: sql`excluded.min_price_usd`,
                maxPriceUsd: sql`excluded.max_price_usd`,
                updatedAt: sql`excluded.updated_at`,
              },
            });

          yield* tx
            .insert(collectionPriceHistory)
            .select(
              tx
                .select({
                  collectionId: priceSnapshot.collectionId,
                  date: sql<string>`${today}`.as("date"),
                  floorUsd: priceSnapshot.minPriceUsd,
                  medianUsd: priceSnapshot.medianPriceUsd,
                  listingCount: priceSnapshot.listingCount,
                })
                .from(priceSnapshot)
                .where(batch),
            )
            .onConflictDoUpdate({
              target: [
                collectionPriceHistory.collectionId,
                collectionPriceHistory.date,
              ],
              set: {
                floorUsd: sql`excluded.floor_usd`,
                medianUsd: sql`excluded.median_usd`,
                listingCount: sql`excluded.listing_count`,
              },
              // most runs change nothing, so skip rewriting those rows
              setWhere: sql`(${collectionPriceHistory.floorUsd}, ${collectionPriceHistory.medianUsd}, ${collectionPriceHistory.listingCount}) is distinct from (excluded.floor_usd, excluded.median_usd, excluded.listing_count)`,
            });
        }

        /**
         * Checked against the snapshot, because a delete can't read the list entries from their
         * index alone and would visit the table for every priced one.
         */
        const evicted = yield* tx
          .delete(collectionPriceStats)
          .where(
            notExists(
              tx
                .select({ one: sql`1` })
                .from(priceSnapshot)
                .where(
                  eq(
                    priceSnapshot.collectionId,
                    collectionPriceStats.collectionId,
                  ),
                ),
            ),
          )
          .returning({ collectionId: collectionPriceStats.collectionId });

        // a collection delisted since an earlier run today has no snapshot
        if (evicted.length > 0) {
          yield* tx.delete(collectionPriceHistory).where(
            and(
              eq(collectionPriceHistory.date, today),
              inArray(
                collectionPriceHistory.collectionId,
                evicted.map((row) => row.collectionId),
              ),
            ),
          );
        }
      }),
    );

    yield* Effect.logInfo("Synced collection price stats");
  }),
} satisfies ScheduledTask;
