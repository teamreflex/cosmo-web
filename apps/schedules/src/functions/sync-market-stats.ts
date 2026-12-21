import { DatabaseIndexer } from "@/db-indexer";
import { MarketSync } from "@/market-sync";
import {
  collectionMarketStats,
  collections,
} from "@apollo/database/indexer/schema";
import {
  fxRates,
  objektListEntries,
  objektLists,
} from "@apollo/database/web/schema";
import { DatabaseWeb } from "@apollo/services/database-web";
import {
  and,
  desc,
  eq,
  getTableName,
  isNotNull,
  notExists,
  sql,
} from "drizzle-orm";
import { Clock, Duration, Effect, Option, Ref } from "effect";
import type { ScheduledTask } from "../task";

// what the stats are computed from
const SOURCE_TABLES = [objektListEntries, objektLists, fxRates].map((table) =>
  getTableName(table),
);

/**
 * The longest a run can be skipped for.
 * A full run also covers what the write counters don't show: a collection the indexer stored
 * after it was listed, or an indexer copy that was restored.
 */
const FULL_RUN_INTERVAL = Duration.hours(1);

/**
 * How many rows were ever inserted, updated or deleted in the source tables, from the counters
 * Postgres keeps per table.
 * They only move after a write commits, up to 10 seconds later on a connection that goes idle.
 */
const countSourceWrites = Effect.fn("countSourceWrites")(function* () {
  const db = yield* DatabaseWeb;
  const [counters] = yield* db
    .select({
      writes:
        sql`sum(pg_stat_get_tuples_inserted(id) + pg_stat_get_tuples_updated(id) + pg_stat_get_tuples_deleted(id))`.mapWith(
          Number,
        ),
    })
    .from(
      sql`unnest(${sql.param(SOURCE_TABLES)}::text[]::regclass[]) as source(id)`,
    );
  return counters?.writes ?? 0;
});

/**
 * Sync each collection's sale listing stats (USD floor at the latest FX rate,
 * listing count, most recent listing) from the web DB into the indexer's
 * `collection_market_stats`, where the market page joins them to `collection`
 * to filter, sort and page in a single query. Every minute, so a sale list
 * edit reaches the market in about a minute, and a run with nothing written
 * since the last one is skipped.
 */
export const syncMarketStatsTask = {
  name: "sync-market-stats",
  cron: "* * * * *",
  effect: Effect.gen(function* () {
    const webDb = yield* DatabaseWeb;
    const indexerDb = yield* DatabaseIndexer;
    const { synced } = yield* MarketSync;

    const now = yield* Clock.currentTimeMillis;
    // read before the aggregate, so a write racing this run is caught on the next one
    const writes = yield* countSourceWrites();
    const previous = yield* Ref.get(synced);
    if (
      Option.isSome(previous) &&
      previous.value.writes === writes &&
      now - previous.value.at < Duration.toMillis(FULL_RUN_INTERVAL)
    ) {
      return;
    }

    // an empty fx_rates would drop every collection from the aggregate and
    // empty the market, so skip the run instead
    const [anyRate] = yield* webDb
      .select({ currency: fxRates.currency })
      .from(fxRates)
      .limit(1);
    if (anyRate === undefined) {
      yield* Effect.logWarning("Skipping market stats: fx_rates is empty");
      return;
    }

    // one index probe per list currency, rather than reading the whole rate history
    const rate = webDb
      .select({ rateToUsd: fxRates.rateToUsd })
      .from(fxRates)
      .where(eq(fxRates.currency, objektLists.currency))
      .orderBy(desc(fxRates.date))
      .limit(1)
      .as("rate");

    // grouping needs no linguistic order, and sorting by the default collation costs several times more
    const slug = sql<string>`${objektListEntries.collectionId} collate "C"`;

    const stats = yield* webDb
      .select({
        slug,
        floorUsd: sql<number>`min(${objektListEntries.price} * ${rate.rateToUsd})::real`,
        listingCount: sql<number>`count(*)::int`.mapWith(Number),
        // created_at is a UTC timestamp without a zone
        lastListedAt: sql<Date>`max(${objektListEntries.createdAt}) at time zone 'utc'`,
      })
      .from(objektListEntries)
      .innerJoin(
        objektLists,
        eq(objektLists.id, objektListEntries.objektListId),
      )
      .crossJoinLateral(rate)
      .where(
        and(
          eq(objektLists.type, "sale"),
          isNotNull(objektListEntries.tokenId),
          isNotNull(objektListEntries.price),
        ),
      )
      .groupBy(slug);

    /**
     * The aggregate travels as one typed array parameter per column, zipped
     * back into rows by `unnest`, keyed by collection id through the slug, and
     * is compared against the indexer's copy there rather than reading that
     * copy back.
     */
    const incoming = sql`(
      select ${collections.id} as "collection_id", i."floorUsd", i."listingCount", i."lastListedAt"
      from unnest(
        ${sql.param(stats.map((s) => s.slug))}::text[],
        ${sql.param(stats.map((s) => s.floorUsd))}::real[],
        ${sql.param(stats.map((s) => s.listingCount))}::int[],
        ${sql.param(stats.map((s) => s.lastListedAt))}::timestamptz[]
      ) as i("slug", "floorUsd", "listingCount", "lastListedAt")
      join ${collections} on ${collections.slug} = i."slug"
    ) as incoming`;

    const { upserted, removed } = yield* indexerDb.transaction((tx) =>
      Effect.gen(function* () {
        const upserted = yield* tx
          .insert(collectionMarketStats)
          .select(
            sql`select "collection_id", "floorUsd", "listingCount", "lastListedAt" from ${incoming}`,
          )
          .onConflictDoUpdate({
            target: collectionMarketStats.collectionId,
            set: {
              floorUsd: sql`excluded.floor_usd`,
              listingCount: sql`excluded.listing_count`,
              lastListedAt: sql`excluded.last_listed_at`,
            },
            // leave unchanged rows alone, so a quiet minute writes nothing
            setWhere: sql`(${collectionMarketStats.floorUsd}, ${collectionMarketStats.listingCount}, ${collectionMarketStats.lastListedAt})
              is distinct from (excluded.floor_usd, excluded.listing_count, excluded.last_listed_at)`,
          })
          .returning({ collectionId: collectionMarketStats.collectionId });

        const removed = yield* tx
          .delete(collectionMarketStats)
          .where(
            notExists(
              sql`(select 1 from ${incoming} where incoming."collection_id" = ${collectionMarketStats.collectionId})`,
            ),
          )
          .returning({ collectionId: collectionMarketStats.collectionId });

        return { upserted, removed };
      }),
    );

    yield* Ref.set(synced, Option.some({ writes, at: now }));

    if (upserted.length > 0 || removed.length > 0) {
      yield* Effect.logInfo(
        `Synced market stats: ${upserted.length} upserted, ${removed.length} removed`,
      );
    }
  }),
} satisfies ScheduledTask;
