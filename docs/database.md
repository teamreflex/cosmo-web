# Databases

Apollo runs two separate Postgres databases, so no query joins them and no transaction spans them.

## The two databases

|                | Indexer DB                                                                                                                                         | Web DB                                                                                      |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Holds          | chain data (collections, objekts, transfers, votes, COMO balances), `list_event_outbox`, and tables derived from them (stats, owners, leaderboard) | users and everything they create: accounts, COSMO links, lists, binders, trades, reports, … |
| DDL lives in   | apps/indexer: the hand-written `db/migrations/*.js`, with TypeORM models for the tables the processor writes through its store                     | `packages/database/src/web/schema.ts` and `src/auth.ts`                                     |
| Drizzle schema | `packages/database/src/indexer/schema.ts`, a hand-kept mirror that only types queries                                                              | `packages/database/src/web/schema.ts`                                                       |
| Migrations     | [docs/migrations.md](migrations.md)                                                                                                                | [docs/migrations.md](migrations.md)                                                         |

What each `@apollo/database` subpath exports: [packages/database/README.md](../packages/database/README.md). The trade tables: [docs/trades/data-model.md](trades/data-model.md).

## How apps connect

| App                                   | Web DB client                                              | Indexer DB client                                                 | Pool               |
| ------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------- | ------------------ |
| apps/web                              | `db` in `@/lib/server/db` (`DATABASE_URL`)                 | `indexer` in `@/lib/server/db/indexer` (`INDEXER_DATABASE_URL`)   | 15 web, 25 indexer |
| apps/web drizzle-kit and `migrate.ts` | `DATABASE_URL_UNPOOLED`                                    | -                                                                 | 1                  |
| apps/schedules                        | `DatabaseWeb` from `@apollo/services` (`WEB_DATABASE_URL`) | `DatabaseIndexer` in `src/db-indexer.ts` (`INDEXER_DATABASE_URL`) | 1 each             |
| apps/chat                             | `DatabaseWeb`                                              | -                                                                 | 10                 |
| apps/indexer                          | -                                                          | TypeORM store (`DB_URL`)                                          |                    |

- apps/web uses the promise driver `drizzle-orm/bun-sql`, because Bun SQL reuses each statement's server-side parse and the Drizzle Postgres driver only reuses `.prepare()`d ones. The Effect apps use the Drizzle Postgres driver's Effect entry, `drizzle-orm/postgres/effect`.
- Every client names its connections in `pg_stat_activity`: web with `application_name` on its URL, the Effect apps with `applicationName` on the client layer.
- Inside an Effect transaction, `db` calls join the transaction; the rule is in the Effect conventions of [docs/tooling.md](tooling.md).
- Locally the pooled URLs go through pgbouncer in transaction mode and the unpooled one straight to Postgres ([docs/tooling.md](tooling.md) lists the ports). Both drivers use named prepared statements there, because the local pgbouncer ports aren't ones the Drizzle Postgres driver detects as a pooler, and pgbouncer's `MAX_PREPARED_STATEMENTS` is what lets that work under transaction pooling.

## Who writes what

| Writer                                                     | Indexer DB                                                                                                                    | Web DB                                                                         |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| apps/indexer processor                                     | chain tables and `serial_reservation`; appends to `list_event_outbox`                                                         | -                                                                              |
| triggers on `objekt`, `collection`, `progress_leaderboard` | `collection_stats`, `collection_owner`, `progress_leaderboard`, `progress_histogram`                                          | -                                                                              |
| apps/web                                                   | collection fields (staff edits, share-data media), `serial_confirmation`                                                      | everything                                                                     |
| apps/schedules                                             | `member`, `collection_market_stats`, `reprint_decision`, `objekt.serial`, purge of drained outbox rows                        | the outbox drain, trade timers, notifications, price and FX stats, gravities   |
| apps/chat                                                  | -                                                                                                                             | `trade_messages`, `report_messages`, `reports`, `notifications`, `staff_audit` |
| scripts, run by hand                                       | `packages/image/scripts/mirror.ts`, `packages/serial-estimation/scripts/*`, `apps/schedules/scripts/simulate.ts` (local only) | -                                                                              |

- The processor never writes the trigger-kept tables. Reindexing around the triggers is in [apps/indexer/CLAUDE.md](../apps/indexer/CLAUDE.md).
- Who writes serials, and when: [docs/cosmo.md](cosmo.md).

## Crossing the databases

- A web server function that touches both reads the indexer first, then opens the web transaction and routes every web call through `tx`. A web transaction held open across an indexer round trip only holds its locks longer.
- `drain-outbox` is the exception: it locks `list_drain_cursor` inside its web transaction and then reads the outbox past it, because the cursor lock is what makes each batch apply exactly once ([apps/schedules/CLAUDE.md](../apps/schedules/CLAUDE.md)).
- Trade rows copy the indexer's collection values (`slug`, `artist`, `member`, `collection_no`, `season`, `class`, `on_offline`), so the trade feed filters without crossing databases.
- `member` and `collection_market_stats` live in the indexer DB although apps/schedules writes them, so the web app's member and market sorts join them to `collection` in one query.
- Rows read from one database reach a query on the other as one typed array per column, `unnest(${sql.param(ids)}::uuid[], …)`, which the driver encodes natively; `fetchListPage()` and `sync-market-stats` are the pattern.

## Identifiers across the databases

The same idea has different names and types in each database, and using the wrong one matches nothing, with no error.

| Concept         | Indexer DB                                                                                                                                                     | Web DB                                                                                                                                                                               |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Collection key  | `collection.id`, a uuid string, which every `collection_id` column holds except `list_event_outbox`'s                                                          | `collection_id` columns hold the slug (`objekt_list_entries`, `collection_data`, `notifications`, `collection_price_stats`, `collection_price_history`); trade tables call it `slug` |
| Collection name | `collection.collection_id` is `"<Season> <Member> <CollectionNo>"`; `collection.slug` is `slugifyObjekt(collection_id)`                                        | -                                                                                                                                                                                    |
| Objekt token id | text in `objekt.id`, `transfer.token_id`, `list_event_outbox.token_id`, `serial_confirmation.token_id` and `reprint_decision`; integer in `serial_reservation` | integer everywhere (`pins`, `binder_entries`, `locked_objekts`, `trade_offer_items`, `notifications`) except text in `objekt_list_entries.token_id`                                  |
| Address         | lowercase `varchar`, lowercased with `addr()` on write                                                                                                         | `citext`: compares case-insensitively, but keeps the case it was stored with                                                                                                         |
| Artist          | `collection.artist` holds COSMO's artist id lowercased (`triples`), as the processor writes it                                                                 | the same lowercased id in the trade tables; COSMO's own id (`tripleS`, a `ValidArtist`) in `events.artist`, `eras.artist` and `gravities.artist`                                     |

- Convert token ids at the boundary: `String(tokenId)` into an indexer query, `Number(row.id)` out of one (`readIndexerTokens()` in `apps/web/src/lib/server/trades/holdings.server.ts`).
- Trade inputs cap token ids at 2^31 - 1 (`tokenIdSchema` in `packages/trades/src/listing.ts`), the integer columns' limit.
- `objekt.id` compares as text, so only ids of equal length sort in numeric order: read a token-id range one digit count at a time (`tokenIdRanges()` in `packages/serial-estimation`).
- A range of short ids also holds every longer id that begins with one of them (`'1200'` to `'1299'` holds `'12345678'`), and a scan walks them all. Read it as a range only where `readsAlone()` says no such id exists, and look the ids up one by one elsewhere.
- Compare a web address with an indexer address through `addr()` or `isEqual()` from `@apollo/util`, because `===` fails on case.
- Lowercase an artist id into an indexer or trade query, and get COSMO's id back from a stored one with `toUiArtist()` (`@apollo/cosmo/types/common`), because `tripleS` never equals `triples`.
- `vote.token_id` and `como_balance.token_id` are gravity and COMO token ids, unrelated to objekt ids.
- `collection.slug` and `collection.collection_id` never change, because web rows, the processor's upsert and the R2 media keys all look collections up by them. Collection edit handlers (`$updateCollection`) write only the editable fields.

## Where types and shared SQL go

- `@apollo/database/web/types` holds what follows from the schema: inferred row types, the `as const` lists that enums and `$type<>()` columns are built from, the jsonb payload unions (`TradeEvent`, `StaffAuditDetail`), and `NewNotification`, the insert shape `notifications_subject_chk` allows.
- Types shaped for the app (projections, joined rows, UI types) go in `apps/web/src/lib/universal/`.
- `@apollo/database/web/sql` holds SQL fragments that apps/web and apps/schedules must compute identically: `bumpUpdatedAt` and `listingPoolState` ([docs/trades/data-model.md](trades/data-model.md)), and the conditions both match rows by when they end a trade ([docs/trades/lifecycle.md](trades/lifecycle.md#ending-a-trade)).

## Querying

The repo runs Drizzle 1.0 with the relational query builder v2. For the full operator list, use the Drizzle llms.txt in [docs/libraries.md](libraries.md).

- Read with `db.query.<table>.findMany()` / `findFirst()` and their `where`, `with` and `columns`.
- Relational `where` takes the object syntax (`{ col: value }`, `{ col: { gte, in, ilike } }`, `AND`/`OR`/`NOT`, `RAW`). `eq()`, `and()` and the other builder functions belong to `db.select()`, and relational `where` rejects them.
- An explicit `undefined` anywhere in `where` throws at runtime, and the types don't catch it. `in: []` matches nothing. Write optional filters with `EmptyFilter` from `drizzle-orm`:

  ```ts
  where: {
    userId: userId ?? EmptyFilter,
    status: statuses.length ? { in: statuses } : EmptyFilter,
    RAW: before ? (t) => sql`${t.id} < ${before}` : EmptyFilter,
  }
  ```

- Prefix search on user input: `ilike: prefixPattern(query)` (`apps/web/src/lib/server/util.server.ts`) escapes `%` and `_`.
- Queries against one database run one after another, never in `Promise.all`, because concurrent queries each take a pooled connection and contend on the same server for little gain. One `db` read and one `indexer` read may run in parallel, as `readTokenStates()` does.
- Use `db.select()` for joins, aggregates and CTEs. Write raw `sql` only where Drizzle has no builder (`array_agg`, `CASE`, `unnest`).
- Bind arrays with `inArray()` or `arrayOverlaps()`, never by joining values into SQL text.
- A query meant to use a partial index writes the index's predicate as literal SQL, not bound parameters, because a generic plan can't prove the index's `WHERE` from a parameter. `openListing` in `apps/web/src/lib/server/trades/feed.server.ts` is the pattern.
- Postgres returns `count`, `sum` and window functions as `bigint`, which bun:sql hands back as a JS `BigInt`. `JSON.stringify` throws on it, and the `sql<number>` annotation converts nothing. Write ``sql<number>`count(*)::int`.mapWith(Number)`` or use Drizzle's `count()` / `$count()`.
- `mode: "bigint"` columns (`list_event_outbox.id`, `list_drain_cursor.seq`) return a real `BigInt` and must stay out of anything serialized.
- Turn an expected constraint violation into an outcome with `isPostgresError(error, "23505", "<index name>")` (`util.server.ts`), as a claim racing for a token does in `trade.server.ts`.
- Hot indexer queries carry `.comment({ fn: "<function name>" })`, so they're named in the database's query statistics. Other queries don't need one.

## Listing an owner's objekts

A profile's objekt and grouped pages (`owned-objekts.server.ts` and `owned-groups.server.ts` in `apps/web/src/lib/server/objekts/`) never join or sort every objekt an owner holds, so an account with 100k objekts answers like any other.

| Page    | Sort                                     | Path                                                                        | Reads                                          |
| ------- | ---------------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------- |
| objekts | newest, oldest, serial                   | walk the owner's index in sort order and stop after the page                | `objekt`                                       |
| objekts | collection number, member, copies, mints | rank the owner's collections, then fetch the copies of those the page spans | `collection_owner`, then `objekt` for the page |
| grouped | collection number, member, copies, mints | one row per collection the owner holds                                      | `collection_owner`                             |
| grouped | newest                                   | group the owner's newest objekts, or every copy when those fall short       | `collection_owner`, then `objekt`              |
| grouped | oldest, serial                           | group every copy, or only those a narrow filter covers                      | `objekt`                                       |
| count   | any                                      | the sum of the owner's copies                                               | `collection_owner`                             |

- Collection filters and the search never join `collection` to an owner's objekts. `withCollectionsMatching()` wraps them as `(collection_id in (select ...)) is true`, a hashed filter, because a join lets the planner reorder around its guess at how many of the owner's rows match, which is off by orders of magnitude for a large account.
- A hashed filter still reads every row the owner has. A grouped page that reads objekts under a narrow filter (`isNarrow()`) lists the held collections first with `heldCollections()` and probes `idx_objekt_owner_collection` with them as one array: a filter that leaves 8 collections of a 107,000-objekt account reads about 300 pages instead of 35,000.
- A broad filter keeps the hashed one, because sorting thousands of ids into that array costs more than the rows it skips.
- `heldCollections()` may join `collection`, because `collection_owner` has one row per collection and every probe stays inside the owner's part of `idx_collection_owner_copies`.
- The newest grouped page reads every objekt received since a cutoff, ties included. That makes its collections the exact start of the full order, so pages agree whether they came from the newest objekts or from every copy.
- The `collection_owner` reads are index-only: `idx_collection_owner_copies` carries `copies`, because one owner's rows are scattered across the table and visiting them costs a large account a page read per collection.
- `idx_objekt_owner_received` and `idx_objekt_owner_collection` hold every column of `objekt`, so a page by arrival and the copies of a ranked page are read without visiting the table. A column added to `objekt` goes in both indexes, or each of those pages visits the table once per objekt.
- The serial sort walks `idx_objekt_owner_serial` for the page's ids and joins their rows, because that index doesn't hold every column.
- With `copies` in an index, the triggers' `copies` updates are never heap-only: each writes an entry to both of the table's indexes, about twice the WAL of a heap-only update, a cost taken for those reads.
- `collection_owner` can't tell which copies are transferable, so under that filter the count, the ranking and the grouped page count the owner's objekts instead.
- The spin account lists only the last month of objekts it received, and has no count, grouped page or [search](search.md#profile-search).
- `collection_owner` has no rows for spin, so its ranking counts that month's objekts.
- Spin fetches a page's copies in a second pass over its month, never one collection at a time, because it holds thousands of old copies of a collection and a probe by collection reads them all.
- A sort by a collection column keeps each collection's copies together, which is what lets a page be cut from a running sum of copies. A sort that interleaves collections belongs on the index walk, with an owner index that leads with its key.
- Time a change to these queries on a large account under both plan modes ([Benchmarking queries](#benchmarking-queries)).

## Reprints

`reprint_decision` says which copies are Reprint Series ones ([how it decides](cosmo.md#reprint-series)). `lib/server/objekts/reprints.server.ts` in apps/web is the only code that reads it, through one of these:

| Reader                                  | For                                                                                                   |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `fetchReprintIds()`, `readReprintIds()` | the copies a page over an owner's objekts returned, once they are known                               |
| `readOwnedReprintIds()`                 | every objekt an owner has at once, which can be more ids than a statement takes as parameters         |
| `isReprint()`, as a column              | a query that already names its tokens, such as a page of transfers                                    |
| `objektVersion`, as a column            | the same, where a mint nobody has judged yet has to read as neither version, such as a trade's checks |
| `withVersion()`, as a filter            | an owner's objekts in one version, such as what a want row takes                                      |

- Never join the table into a query over an owner's objekts: on a large account that added about 10 ms to a page of stacks.
- `withVersion()` reads the owner's copies received since the sale once, as a hashed filter. A lookup per objekt is costed for the whole account, which turns JIT on: it took a 107,000-objekt account's want from 40 ms to 860 ms.
- `isReprint()` is a scalar subquery, not an `exists`, because Postgres may answer an `exists` by hashing the whole table. That took the read behind a listing's candidates from 5 ms to 64 ms.
- Only copies received since `REPRINT_START` (`@apollo/cosmo/reprints`) can be reprints, which leaves out nearly all of a large account's.
- Pins are looked up outside their day-long cache, because an objekt can be pinned before `decide-reprints` has judged it.

## Schema conventions (web DB)

- Timestamp columns use `mode: "date"`. `drizzle-orm/bun-sql` throws on reading a `timestamptz` column in string mode, and string mode's Postgres text breaks older Safari. `mode` only affects JS, so changing it needs no migration, but it changes every consumer's type.
- A `Date` read from the database becomes an ISO string at a JSON boundary, such as a `remember()` cache without a schema, so wire types that get cached hold `toISOString()` strings, as `Objekt.Token.acquiredAt` does.
- `createdAt` and `createdTimestamp()` from `@apollo/database/custom` make `timestamp` columns without a time zone, holding UTC. Trades, notifications and `list_drain_cursor` use `timestamptz`.
- Raw SQL that reads a zoneless column as an instant converts it with `at time zone 'utc'`, as `sync-market-stats` does.
- CHECK constraints live in the Drizzle schema, never in hand-written SQL, because drizzle-kit only knows what the snapshot holds. Several encode a per-row state machine (`trade_offers_*_chk`, `notifications_subject_chk`, `trade_listing_wants_shape_chk`).
- A check that lists enum values inlines them with `sqlValues()`, because drizzle-kit can't parameterise a check.
- Enum values come from the `as const` lists in `web/types.ts`. Append new values at the end, so the migration is a plain `ADD VALUE`. When the value can be used is in [docs/migrations.md](migrations.md).
- A descending index column needs `.desc().nullsFirst()`. Bare `.desc()` emits `DESC NULLS LAST`, which a plain `ORDER BY col DESC` can't use (`fx_rates_currency_date_idx`).
- `cosmo_account_username_change_trigger` (migration `20250805153212_bizarre_roughhouse`) appends to `cosmo_account_changes` on a username change. drizzle-kit doesn't know it exists.
- How a foreign key to `user.id` behaves on account deletion is in [docs/accounts.md](accounts.md).

## Append-only audit tables

- `staff_audit` and `cosmo_link_audit` are only ever inserted into, and must outlive the accounts they name.
- Their user columns are plain text ids with no foreign key. The relation is declared only in `relations.ts`, and a deleted user reads back as null.
- Order their rows by `id`, because `defaultNow()` is the transaction's start time and every row one transaction writes shares a `created_at`.
- `report_messages` also skips the user foreign key, so the evidence survives deletion; `user_feedback_stats` has no user column at all ([trades/feedback.md](trades/feedback.md#ratings)).

## Benchmarking queries

To time a query cold without restarting the shared Postgres container, empty Postgres's buffers and the OS page cache first.

1. Empty Postgres's buffers: `create extension if not exists pg_buffercache;`, then `checkpoint; select pg_buffercache_evict(bufferid) from pg_buffercache where relfilenode is not null;`.
2. Empty the OS page cache: `docker run --rm --privileged --entrypoint sh postgres:17.6-alpine -c 'sync; echo 3 > /proc/sys/vm/drop_caches'`. `docker exec --privileged` into the running container doesn't work, because `/proc/sys` stays read-only there.
3. Run the query with `EXPLAIN (ANALYZE, BUFFERS)`.

- Compare buffer hits and reads as well as execution time, because fast local disks can hide slow I/O.
- Bun SQL caches prepared statements by query text, so apps/web and apps/schedules run a statement under a custom plan or a generic one, depending on what its connection ran before.
- For a query keyed by owner the two plans can differ by orders of magnitude on a large account, so time it under both: connect straight to Postgres as a role with `plan_cache_mode = force_custom_plan`, then as one with `force_generic_plan` (`ALTER ROLE ... SET`).
- `psql` with literal values only ever shows the custom plan.
- The processor's TypeORM plans every call with its parameters, so a processor query only needs the custom plan.
- The database has half a CPU, so queries timed back to back spend each other's quota and stall. Pause about 100 ms before each timed run.
- Try scratch tables and column changes in a throwaway schema and clean up with `DROP SCHEMA … CASCADE`, because `DROP COLUMN` on a real table leaves the dropped column in the table's definition.

## Where to start

- New web table or column: edit `web/schema.ts`, add relations to `web/relations.ts` and the row type to `web/types.ts`, then generate the migration ([docs/migrations.md](migrations.md)).
- New enum value: append it to its list in `web/types.ts`.
- New indexer column: the procedure is under "Schema changes" in [apps/indexer/CLAUDE.md](../apps/indexer/CLAUDE.md).
- An indexer column that reaches the UI: add it to `Objekt.Collection`, or to `Objekt.Token` for an objekt column, and read it in `Objekt.fromIndexer()` or `Objekt.tokenFromRow()` (`apps/web/src/lib/universal/objekt-conversion.ts`), which every server function returning owned objekts, pins or collection groups goes through. A column `fromIndexer()` reads also goes in `collectionDocumentSchema`, because search hits pass through the same converter ([search.md](search.md#the-contract-with-appsweb)).
- A query that crosses databases: read the indexer first, convert token ids and slugs at the boundary, then open the web transaction.
