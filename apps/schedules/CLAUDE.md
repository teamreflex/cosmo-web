# apps/schedules

One long-running Bun process, built with Effect, that runs Apollo's cron tasks and the workers for the web app's job queues. `README.md` has the task schedules, the queue list, the env vars and the drain pipeline diagram; general Effect conventions are in [`docs/tooling.md`](../../docs/tooling.md).

## Process shape

- `src/main.ts` provides `servicesLayer` and `queueWorkers`, forks one fiber per `SCHEDULED_TASKS` entry, then waits on `Effect.never`, because returning would interrupt the task fibers.
- Every service layer builds at boot, so a missing env var stops the whole process, the drain included. `bun run task` fails the same way.
- Env files are loaded by the package scripts' `--env-file` flags, never by code.

## Services

All of them are merged into `servicesLayer` (`src/services.ts`), which `main.ts` and `src/run-task.ts` both provide.

| Service                | From                            | What to know                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DatabaseWeb`, `WebTx` | `@apollo/services/database-web` | built once as `webDatabaseLayer`, with one connection                                                                                                                                                                                                                                                                                                                         |
| `DatabaseIndexer`      | `src/db-indexer.ts`             | one connection                                                                                                                                                                                                                                                                                                                                                                |
| `Redis.Redis`          | `@apollo/services/redis`        | queues, caches and `trade-events`                                                                                                                                                                                                                                                                                                                                             |
| `ProxiedToken`         | `src/proxied-token.ts`          | the newest `cosmo_tokens` row; an expired access JWT is refreshed through `refreshV3()` into a new row                                                                                                                                                                                                                                                                        |
| `CosmoKey`             | `src/cosmo-key.ts`              | the Redis `cosmo-key` value set from the admin cache page, else `COSMO_KEY`                                                                                                                                                                                                                                                                                                   |
| `Exchangerate`         | `src/exchangerate.ts`           | its errors drop the HTTP client error, because the request URL embeds the API key                                                                                                                                                                                                                                                                                             |
| `Chain`                | `src/chain.ts`                  | Base through eRPC at `RPC_ENDPOINT`; `blockTimestamp()` and `comoByMint()`. One JSON-RPC request per HTTP call, never a batch, because only a lone request shows eRPC's rate limit as HTTP 429 ([`apps/erpc/README.md`](../erpc/README.md#what-a-client-gets)). A 429, a 5xx or a connection error is retried 3 times inside the call's 25 seconds; a JSON-RPC error fails it |
| `Mailer`               | `src/mailer.ts`                 | `enabled` mirrors `NOTIFICATION_EMAILS`. Only while it is on does the service also have `send()` (SES through `@apollo/mail`), `config` (the values templates render with), `appUrl()` (links) and `cdnUrl` (objekt images). Never `send()` inside a web transaction, because it would hold the one connection through an SES call                                            |
| `Discord`              | `src/discord.ts`                | `alertDispute()` reads the trade's parties and items through `DatabaseWeb` and `DatabaseIndexer`, then posts to `DISCORD_DISPUTE_WEBHOOK_URL`, or does nothing while it is unset; never call it inside a web transaction. It logs failures instead of failing, and never logs the HTTP error, because its URL is the webhook's secret                                         |
| `Typesense`            | `src/typesense.ts`              | `client` is built without a request, so boot needs only its env vars; `imported` is what `sync-typesense` has imported in this process                                                                                                                                                                                                                                        |
| `MarketSync`           | `src/market-sync.ts`            | `synced` is the write count and start time of the last `sync-market-stats` run in this process, which decides whether the next one is skipped                                                                                                                                                                                                                                 |

A task that needs a new service adds it to the closed requirement union of `ScheduledTask` in `src/task.ts` and to `servicesLayer`.

## One connection per database

- The web client has `max: 1`. Every task fiber and the queue worker share it, so the process runs one web statement at a time.
- `db.transaction` holds that connection until it commits or rolls back, so every other web query in the process waits for it.
- A `db` call inside a transaction runs on the transaction's connection and commits or rolls back with it, because the driver finds the transaction in the fiber's context.
- Reuse `webDatabaseLayer` everywhere. A second `DatabaseWeb.layer()` call opens a second client ([`docs/tooling.md`](../../docs/tooling.md) explains why).
- The indexer client also has one connection, so each statement of an indexer job delays every other indexer read in the process; `recompute-serials` pauses between collections to let them through.

## Task model

- A task is a `ScheduledTask` in `src/functions/<name>.ts`, registered in `SCHEDULED_TASKS` (`src/task.ts`).
- `createResilientTask()` parses the cron in `timezone` (default UTC) and retries a failed run 3 times with exponential backoff from 1 s. A run still failing is logged with its cause, and the task waits for the next tick, so the fiber never dies.
- A task runs once at boot, then on its cron. `runAtBoot: false` makes it wait for the first tick instead; heavy tasks (`recompute-serials`) set it, because every restart otherwise runs every task at once.
- Runs of one task never overlap inside one process. Two processes can overlap (dev plus `bun run task`, or dev plus the compose `schedules` service); the drain and the timers stay correct because of their locks.
- `bun run task <name>` runs one task once with the same services, no queue workers and no retries, and exits non-zero on failure.
- A task's effect runs again on every tick, so state that must outlive a run lives in a service, which is built once per process (`Typesense.imported`, `MarketSync.synced`).
- Adding a task: export it with `satisfies ScheduledTask`, register it, and give it a `/** */` docblock saying what it does and why it has that cadence.

## Tasks

| Task                          | Data flow                               | What to know                                                                                                                                                                                                                                                                      |
| ----------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `drain-outbox`                | indexer → web, Redis                    | see [drain-outbox](#drain-outbox)                                                                                                                                                                                                                                                 |
| `trade-timers`                | web, Redis                              | see [trade-timers](#trade-timers)                                                                                                                                                                                                                                                 |
| `send-notification-emails`    | web, Redis, SES                         | see [docs/trades/notification-emails.md](../../docs/trades/notification-emails.md)                                                                                                                                                                                                |
| `sync-market-stats`           | web → indexer `collection_market_stats` | see [sync-market-stats](#sync-market-stats)                                                                                                                                                                                                                                       |
| `sync-processor-head`         | indexer → RPC → Redis                   | stores the newest `hot_block` height's timestamp, else finalized `status.height`'s, because `status.height` trails the head by `RPC_FINALITY` blocks; the key is in [docs/tooling.md](../../docs/tooling.md#redis)                                                                |
| `decide-reprints`             | indexer, RPC → `reprint_decision`       | see [decide-reprints](#decide-reprints)                                                                                                                                                                                                                                           |
| `apply-serial-confirmations`  | indexer                                 | re-estimates every collection holding a `serial_confirmation` its objekt doesn't match yet                                                                                                                                                                                        |
| `sync-typesense`              | indexer, web → Typesense                | see [docs/search.md](../../docs/search.md)                                                                                                                                                                                                                                        |
| `sync-gravities`              | COSMO → web                             | only inserts gravities not stored yet and never updates stored ones; a failed poll fetch skips the rest of that artist, a failed insert skips that gravity                                                                                                                        |
| `clear-objekt-stats`          | Redis                                   | `DEL objekt-stats` ([docs/tooling.md](../../docs/tooling.md#redis))                                                                                                                                                                                                               |
| `chat-retention`              | web                                     | nulls the `body` of `text` messages `CHAT_RETENTION_DAYS` after their trade ended, decrypting nothing; it reads only messages that still have a body (`trade_messages_body_idx`), so blanked ones cost it nothing; what survives is in [`apps/chat/README.md`](../chat/README.md) |
| `sync-collection-price-stats` | web                                     | one transaction, which computes every price into a temporary table and writes 500 collections a statement from it; skips while `fx_rates` is empty, because it would evict every collection; the day's last run is that UTC date's `collection_price_history` snapshot            |
| `sync-fx-rates`               | API → web `fx_rates`                    | stores the inverse of the API's USD-base rate (`rate_to_usd` is USD per unit), upserted on `(date, currency)`                                                                                                                                                                     |
| `sync-members`                | COSMO → indexer `member`                | upserted on `name`; fails with `NoMembersError` when COSMO returns none                                                                                                                                                                                                           |
| `recompute-serials`           | indexer                                 | `runAtBoot: false`; collections with an objekt minted in the last 25 h; see [recompute-serials](#recompute-serials)                                                                                                                                                               |

## sync-market-stats

A run is skipped when nothing was written to `objekt_list_entries`, `objekt_lists` or `fx_rates` since the last one, because the aggregate reads every priced entry and sends a row per collection.

- "Written" comes from the counters Postgres keeps per table (`pg_stat_get_tuples_inserted()` and its siblings), so no code that edits a list has to report it. A table the aggregate starts reading must be added to `SOURCE_TABLES`, or its changes wait for the hourly run.
- The counters move only after a commit, up to 10 seconds later on a connection that goes idle, so an edit can wait for the run after next. They are read before the aggregate, so a write racing a run is caught by the next one.
- A run is never skipped for more than an hour, which covers what the counters can't show: a collection indexed after it was listed, or a restored indexer DB.
- It also skips while `fx_rates` is empty, because an empty rate table would empty `/market`.
- Rows that didn't change are not rewritten.

## decide-reprints

Decides which objekts are Reprint Series. The rule and what it assumes are in [`docs/cosmo.md`](../../docs/cosmo.md#reprint-series); `decideMints()` in `src/reprints.ts` is the rule in code, pure and tested.

```
  transfer: mints from the newest decided one on, oldest first, 100 a batch, 5 batches a run
        |  digital, 01 season, 2 minutes behind the newest indexed transfer
        v
  Chain.comoByMint(hash)   one receipt per transaction; any failure stops the run
        |
        +-- transfer to Addresses.SPIN, unclaimed  -- 0 COMO -------> spun
        +-- outbox transferability = false ---------- Special ------> grid
        v
  insert reprint_decision   is_reprint, decided_by, como, spun_token_id
```

- Its position is the newest `minted_at` in the table. To redo decisions, delete every row from a time on, never a few in the middle, because the task never looks behind the newest and later rewards copy earlier ones.
- A redo can't judge a grid older than 7 days, because the drain has [purged](#purge) its locks by then: the Special becomes `unknown`. The same happens to grids the task falls that far behind on.
- A mint waits until a transfer 2 minutes newer is indexed. Measured against the clock instead, a processor catching up would let the task pass a second before all of its mints and locks are stored.
- A receipt that can't be read fails its batch before anything is stored, and the next run starts at the same mints. Never skip one, because every reward spun from it would copy a missing answer.
- A spin is claimed once, by `spun_token_id`'s unique constraint. A reward takes the newest unclaimed spin of its account, artist and season from 3 seconds to an hour earlier.
- A grid's locks are the ones nearest its Special's mint, within 10 seconds, of the same account, season and member. The outbox has no account, so it comes from `objekt.owner`, which a lock keeps from changing.

## recompute-serials

`recomputeCollections()` re-estimates one collection at a time and writes it before reading the next. The model is in [`docs/cosmo.md`](../../docs/cosmo.md#serials).

| Collection                                                 | Read                                                                         | Why                                                       |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------- |
| digital, in the daily run                                  | from its lowest mint of the last 49 h up, and the one objekt below as anchor | a digital serial depends only on the objekts below it     |
| physical, coupon set, claim block, or nothing to anchor on | whole                                                                        | chunks and claim blocks count from the collection's start |
| any, from `apply-serial-confirmations`                     | whole                                                                        | a confirmation re-anchors every estimate above it         |

- The daily run never reads a digital serial below that lowest mint. One left wrong there stays until `scripts/backfill.ts serials` in `packages/serial-estimation` recomputes the collection, which is also how a rule change reaches stored digital serials.
- The 49 hours cover two runs, so a serial the first run lost to the processor's upsert of a stale objekt is written again by the next.
- The mints of those 49 hours are read an hour per statement, and the highest token id among the newest mints bounds every read, so objekts minted during a run wait for the next one.
- Serials are written 100 per statement with a pause after each, because a changed serial rewrites the objekt's entry in every index.
- It is idempotent: every run estimates from what is stored.

`loadReservation()` finds other collections' objekts in a physical's reserved ranges, which decides its chunks:

| Range                                                                | Read                                                                                                                                                                                 |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| not cut into chunks (`isChunked()`)                                  | nothing: it is one chunk whoever else is in it                                                                                                                                       |
| ids that sort together (`readsAlone()`)                              | one count from the primary key alone; only a count above what the collection holds there is followed by a count of both from their indexes, then a lookup of the ids between its own |
| ids with longer ids sorting between them, or spanning two id lengths | probed id by id, 500 a statement                                                                                                                                                     |

- The follow-up counts every objekt in the range and the collection's own in one statement, so both see the same objekts: one of its own scanned since the collection was read would otherwise look like another collection's.
- No lookup reads a primary-key range and filters out the collection's own objekts, because that visits the table for every id in range, and with a `LIMIT` it can be planned as a scan of the whole table.
- Why a range of short ids can't be read as a range is in [`docs/database.md`](../../docs/database.md#identifiers-across-the-databases).

## drain-outbox

`README.md` draws the pipeline and its transaction boundary. What the drain decides for each trade, listing and offer is in [`docs/trades/drain.md`](../../docs/trades/drain.md).

### Exactly-once

- `lockCursor()` locks `list_drain_cursor` row `outbox-drain` `FOR UPDATE` first, and the batch is read past its `seq`.
- The list, pin and binder deletes, the trade writes and the cursor advance commit in one web transaction. A crash rolls all of them back, and an overlapping run waits on the cursor lock, then reads past the new `seq`.
- The outbox read goes through the indexer connection, outside the web transaction.
- The pin cache `DEL` and the `trade-events` `PUBLISH` run after the commit and are not retried if Redis fails, because the rows are already past the cursor. Keep them after the commit: subscribers must never hear of writes that can still roll back.

### Outbox contract

- Only one writer appends to `list_event_outbox`, committing in id order: the processor, or locally `bun run simulate` with the processor off. The drain reads `id > seq` and never looks back, so a lower id committed late is skipped forever.
- A row `parseOutboxRow()` can't narrow fails the batch with `MalformedOutboxRowError`, and every retry reads the same row. Until someone fixes it, lists stop clearing, trades stop completing and the watermark stalls.
- A hot-block rollback deletes the `transfer` row but not its outbox row ([`apps/indexer/CLAUDE.md`](../indexer/CLAUDE.md)), so a null `transfer.hash` on the left join means rolled back. What the drain does with such a row is in [`docs/trades/drain.md`](../../docs/trades/drain.md).

### Watermark

- The cursor's `chain_time` is set to `greatest(chain_time, newest timestamp in the batch)`. It skips the initial null and never moves backwards.
- It moves only when rows are drained. A quiet chain leaves it behind the clock, and trade deadlines wait for it.

### Lists, pins and binders

- `planBatch()` in `src/outbox.ts` is pure and tested. It collects every transferred token, and `applyPlan()` deletes their list entries, pins and binder entries and clears binder covers on them.
- Pin caches are busted under both the address and the username `pinCacheKey()`, because the web app reads pins under either. Owners of pinned binders whose first page or cover changed are busted too.

### Trades

- `applyTrades()` runs in the same transaction, after `applyPlan()`, taking its locks in the order [`docs/locking.md`](../../docs/locking.md) gives for the drain.
- Its candidate read is unlocked; `lockLiveTrades()` drops a trade that ended since.

### Purge

- `purgeOutbox()` deletes rows older than 7 days whose id is at or below the applied `seq`. Keep both conditions, because age alone would delete rows a long drain outage never applied.
- An empty batch warns when the cursor is past the outbox's max id, which means the indexer DB was restored or replaced. It still purges.
- Changing the outbox's columns needs the release order in [`docs/migrations.md`](../../docs/migrations.md#order-for-outbox-changes).

## trade-timers

```
  chain tx timestamp --> outbox row --> drain --> list_drain_cursor.chain_time
                                                  (the watermark)
                                                           |
  trade-timers, every minute, three passes in order:       |
   1. expire pending offers        expires_at <= now()     |   DB clock
   2. end pending offers on listings that aren't open      |   no time involved
   3. end accepted trades          deadline_at <= watermark <-- cursor FOR SHARE
        transition(time_out):
          something done or marked paid, some owed -> disputed  (disputeAtDeadline)
          neither                    -> timed_out  (endTrade; picks stay in the pool)
        then closeSpentListings once on every ended trade's listing

  each pass: its own transaction, <= 100 rows, users FOR KEY SHARE then rows in
  id order, the UPDATE re-checks the condition, trade-events published after commit
```

- Passes 1 and 2 scan for due offers before opening their transaction, so a minute with nothing due opens none. The scan is unlocked, so every guarded `UPDATE` re-checks its condition; an offer answered in the meantime is left alone.
- Due-row queries spell `kind = 'trade' AND status = '<literal>'` as raw SQL, so `trade_offers_expiry_idx` and `trade_offers_deadline_idx` serve them.
- Pass 2 locks no listing, because a listing never reopens.
- Pass 3 closes each listing only after all its due trades have ended, since one live trade keeps it open. Its posters need no extra lock: each is a trade's `from` party, already locked.
- Pass 3 posts each `deadline_passed` dispute to Discord after its commit ([`docs/moderation.md`](../../docs/moderation.md#disputes)).
- Pass 3 logs an error and stops while the watermark is null. It logs an error and carries on when the watermark trails the clock by more than 10 minutes, which usually means the drain is stuck.
- What each outcome means for the trade and who is notified: [`docs/trades/lifecycle.md`](../../docs/trades/lifecycle.md).

## Shared trade helpers (`src/trades.ts`)

- `lockUsers()`, `lockLiveTrades()` and `lockListings()` each take their locks in one statement ordered by id.
- `endTrade()` and `disputeAtDeadline()` die (`Effect.die`) when their guarded update matches nothing, since the caller holds the lock.
- `endTrade()` returns its trade's listings instead of closing them. The caller runs `closeSpentListings()` once its batch has ended every trade, and inserts the `listing_closed` notifications it returns.
- `insertTradeNotifications()` skips recipients `lockUsers()` didn't return and recipients with an active ban.
- `banActive` is the SQL mirror of `isBanActive()` ([`packages/auth/README.md`](../../packages/auth/README.md)); change both together.
- The web app has its own trade writes on the promise driver (`apps/web/src/lib/server/trades/`). What the two share when a trade ends, and what to change in both, is in [`docs/trades/lifecycle.md`](../../docs/trades/lifecycle.md#ending-a-trade).

## Queues

```
  apps/web                        Redis                        apps/schedules
  list add commits
  queueTradeNotifications()
    offer(job) --------------->  "trade-notifications"  ---->  take loop (one per queue)
    Redis error -> Sentry,        PersistedQueue store           |
    never thrown                                                 v
                                                handle(job): source list still
                                                trade-active? no -> done
                                                insertNotifications, ON CONFLICT
                                                DO NOTHING (notifications_trade_dedup_idx)
                                                  |                     |
                                               success               failure
                                                  v                     v
                                     completed, id kept 30 days   retried with backoff;
                                     (cleanupLayer, hourly)       failed list after 10
```

- `@apollo/queue` defines one `Context.Service` per queue that owns its name, job `Schema` and Redis store, so the two apps can't disagree about it. Each app provides its own `Redis.Redis`.
- The web app offers after its transaction commits, so the worker never reads uncommitted data, and reports a Redis failure instead of throwing it, because a client retry would repeat the list add.
- Offers carry no id, so nothing dedups at offer time.
- Delivery is at least once, so a handler must be safe to run twice and must first check that its job still applies. A list deleted before the job runs would otherwise fail every insert on a foreign key.
- A job that fails to decode is marked failed at once. A job schema change old jobs can't decode needs a new queue name (`<name>-v2`); drain the old queue before removing it.
- `createQueueWorker()` (`src/queue.ts`) forks one take loop that logs a failure and sleeps 1 s before the next take. Run one loop per queue: with one web connection, more would only wait on each other.
- `cleanupLayer` keeps failed jobs forever and runs only in this app.
- Adding a queue: add its service to `@apollo/queue`, provide its layer in the web runtime (`apps/web/src/lib/server/runtime.server.ts`), create `src/queues/<name>.ts` exporting a `createQueueWorker()` layer with a `/** */` docblock, and merge it into `queueWorkers` in `main.ts`.

## Running locally

- `turbo dev --filter schedules` runs it in watch mode and starts the docker services. `bun run dev` here does the same without them.
- A host run reaches the chain only while the `erpc` service is up (`docker compose up erpc`), because only the `processor` and `schedules` containers start it; without it every task that uses `Chain` fails each tick.
- Stop every other copy (dev, or the compose `schedules` service that `DEV_SCHEDULES=true` starts) before `bun run task drain-outbox`, `trade-timers` or `send-notification-emails`, or that copy picks up the rows first.
- `bun test` covers the pure planners: the drain's (`tests/outbox.test.ts`), the notification emails' (`tests/notification-emails.test.ts`), the Reprint Series rule (`tests/reprints.test.ts`) and the COMO read from receipts (`tests/receipts.test.ts`, on real Base ones). The drain's DB paths are checked by simulating the chain; its trade decisions are tested in `packages/trades` (`turbo test --filter @apollo/trades`).

### Simulating the chain

The processor stays off, and `bun run simulate` (`scripts/simulate.ts`) writes chain activity into the local indexer DB.

- `simulate init` sets the cursor's `seq` to the outbox's max id. Run it after restoring either database, or the drain skips the simulated rows. It doesn't touch `chain_time`.
- `simulate transfer --token <id> --to <address> [--at <iso>]` moves the objekt and appends a `transfer` row and its outbox row. `--at` sets the chain timestamp (default now).
- `simulate transferability --token <id> --transferable <true|false>` flips the objekt and appends a `transferability` outbox row.
- Each command writes in one indexer transaction and journals the objekt's previous state in the `simulate` schema.
- `simulate reset` reverts every simulated row from the journal. Web-side effects of drained rows stay, and the outbox sequence stays advanced, so a later row never reuses an id the drain has passed.
- Seed the watermark: simulate a transfer of an objekt in no list or trade to `0x000000000000000000000000000000000000dEaD`, then `bun run task drain-outbox`.
- Simulate a hot-block rollback: delete the `transfer` row an outbox row names before draining.

### Making timers due

Move a deadline behind the watermark or an expiry into the past, then `bun run task trade-timers`:

- `UPDATE trade_offers SET deadline_at = (SELECT chain_time FROM list_drain_cursor WHERE name = 'outbox-drain') - interval '1 second' WHERE id = '<trade>'`
- `UPDATE trade_offers SET expires_at = now() - interval '1 second' WHERE id = '<offer>'`

## Where to start

- New cron task: `src/functions/`, `SCHEDULED_TASKS`, and the `ScheduledTask` requirement union if it needs a new service.
- What the drain does to lists, pins and binders: `src/outbox.ts` (pure, tested), then `applyPlan()`.
- What the drain does to trades: `packages/trades/src/transfers.ts` first, then `applyTrades()` and `breakOffers()` in `src/functions/drain-outbox.ts`.
- Timer behaviour: `src/functions/trade-timers.ts`, `transition()` and `offerTransition()` in `packages/trades/src/lifecycle.ts`, and `src/trades.ts`.
- New background job from the web app: `packages/queue`, then `src/queues/`.
- What makes an objekt Reprint Series: `decideMints()` in `src/reprints.ts`, then the reads in `src/functions/decide-reprints.ts`.
- Search fields, synonyms and what `sync-typesense` imports: [docs/search.md](../../docs/search.md).
- Who gets a notification email and what it says: `planEmails()` in `src/notification-emails.ts` (pure), with the wording and layout in `@apollo/mail`; the claim, release and send are in `src/functions/send-notification-emails.tsx` ([docs/trades/notification-emails.md](../../docs/trades/notification-emails.md)).
