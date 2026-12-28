# apps/schedules

One long-running Bun process, built with Effect, that runs Apollo's cron tasks and the workers for the web app's job queues. `README.md` has the task schedules, the queue list, the env vars and the drain pipeline diagram; general Effect conventions are in [`docs/tooling.md`](../../docs/tooling.md).

## Process shape

- `src/main.ts` provides `servicesLayer` and `queueWorkers`, forks one fiber per `SCHEDULED_TASKS` entry, then waits on `Effect.never`, because returning would interrupt the task fibers.
- Every service layer builds at boot, so a missing env var stops the whole process, the drain included. `bun run task` fails the same way.

## Services

Every service is merged into `servicesLayer` (`src/services.ts`), which `main.ts` and `src/run-task.ts` both provide. A task that needs a new one adds it there and to the closed requirement union of `ScheduledTask` in `src/task.ts`.

- `Chain` (`src/chain.ts`) sends one JSON-RPC request per HTTP call, never a batch, because only a lone request shows eRPC's rate limit as HTTP 429 ([`apps/erpc/README.md`](../erpc/README.md#what-a-client-gets)).
- `Exchangerate` and `Discord` never pass on or log the HTTP client error, because its URL holds the API key or the webhook's secret.
- Never call `Mailer.send()` or `Discord.alertDispute()` inside a web transaction, because it would hold the one connection through the request.
- `Mailer` has `send()` only while `NOTIFICATION_EMAILS` is on.
- `Typesense` builds its client without a request, so a Typesense outage never stops the boot.

## One connection per database

- The web client has `max: 1`. Every task fiber and the queue worker share it, so the process runs one web statement at a time.
- `db.transaction` holds that connection until it commits or rolls back, so every other web query in the process waits for it.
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

Schedules and purposes are in [`README.md`](README.md#tasks). `sync-typesense` is described in [docs/search.md](../../docs/search.md), `send-notification-emails` in [docs/trades/notification-emails.md](../../docs/trades/notification-emails.md), and the rest with rules of their own below.

- `sync-processor-head` stores the newest `hot_block` height's timestamp, because the finalized `status.height`, its fallback while there are none, trails the head by `RPC_FINALITY` blocks.
- `sync-gravities` only inserts gravities not stored yet and never updates stored ones. A failed poll fetch skips the rest of that artist, and a failed insert only that gravity.
- `sync-collection-price-stats` skips while `fx_rates` is empty, because an empty rate table would evict every collection. The day's last run is that UTC date's `collection_price_history` snapshot.
- `sync-fx-rates` stores the inverse of the API's USD-base rate: `rate_to_usd` is USD per unit.

## sync-market-stats

A run is skipped when nothing was written to `objekt_list_entries`, `objekt_lists` or `fx_rates` since the last one, because the aggregate reads every priced entry and sends a row per collection.

- "Written" comes from the counters Postgres keeps per table (`pg_stat_get_tuples_inserted()` and its siblings), so no code that edits a list has to report it. A table the aggregate starts reading must be added to `SOURCE_TABLES`, or its changes wait for the hourly run.
- The counters move only after a commit, up to 10 seconds later on a connection that goes idle, so an edit can wait for the run after next. They are read before the aggregate, so a write racing a run is caught by the next one.
- A run is never skipped for more than an hour, which covers what the counters can't show: a collection indexed after it was listed, or a restored indexer DB.
- It also skips while `fx_rates` is empty, because an empty rate table would empty `/market`.

## decide-reprints

Decides which objekts are Reprint Series. The rule and what it assumes are in [`docs/cosmo.md`](../../docs/cosmo.md#reprint-series); `decideMints()` in `src/reprints.ts` is the rule in code, pure and tested.

```
  transfer: mints from the newest decided one on, oldest first, 500 a batch until caught up
        |  digital, 01 season, 2 minutes behind the newest indexed transfer
        |  transfer.como: 0 is a spin reward; null stops the run
        |
        +-- transfer to Addresses.SPIN, unclaimed  -- 0 COMO -------> spun
        +-- outbox transferability = false ---------- Special ------> grid
        v
  insert reprint_decision   is_reprint, decided_by, como, spun_token_id
```

- Its position is the newest `minted_at` in the table. To redo decisions, delete every row from a time on, never a few in the middle, because the task never looks behind the newest and later rewards copy earlier ones.
- A redo can't judge a grid older than 7 days, because the drain has [purged](#purge) its locks by then: the Special becomes `unknown`. The same happens to grids the task falls that far behind on.
- A mint waits until a transfer 2 minutes newer is indexed. Measured against the clock instead, a processor catching up would let the task pass a second before all of its mints and locks are stored.
- A mint with a null `como` fails its batch before anything is stored, and every run after it. That is a mint stored before the column existed, so its COMO has to be set by hand. Never skip one or read it as 0, because every reward spun from it would copy a wrong answer.
- A spin is claimed once, by `spun_token_id`'s unique constraint.
- The outbox has no account, so a grid lock's comes from `objekt.owner`, which a lock keeps from changing.

## recompute-serials

`recomputeCollections()` re-estimates one collection at a time and writes it before reading the next. The model is in [`docs/cosmo.md`](../../docs/cosmo.md#serials).

| Collection                                                 | Read                                                                         | Why                                                       |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------- |
| digital, in the daily run                                  | from its lowest mint of the last 49 h up, and the one objekt below as anchor | a digital serial depends only on the objekts below it     |
| physical, coupon set, claim block, or nothing to anchor on | whole                                                                        | chunks and claim blocks count from the collection's start |
| any, from `apply-serial-confirmations`                     | whole                                                                        | a confirmation re-anchors every estimate above it         |

- The daily run never reads a digital serial below that lowest mint. One left wrong there stays until `scripts/backfill.ts serials` in `packages/serial-estimation` recomputes the collection, which is also how a rule change reaches stored digital serials.
- The 49 hours cover two runs, so a serial the first run lost to the processor's upsert of a stale objekt is written again by the next.
- A digital read stops at the highest token id among the newest mints, so objekts minted during a run wait for the next one. Whole reads have no upper bound.
- Serials are written 100 per statement with a pause after each, because a changed serial rewrites the objekt's entry in every index.

`loadReservation()` finds other collections' objekts in a physical's reserved ranges, which decides its chunks. Its docblock says how each kind of range is read.

- No lookup reads a primary-key range and filters out the collection's own objekts, because that visits the table for every id in range, and with a `LIMIT` it can be planned as a scan of the whole table.
- Why a range of short ids can't be read as a range is in [`docs/database.md`](../../docs/database.md#identifiers-across-the-databases).

## drain-outbox

`README.md` draws the pipeline and its transaction boundary. What the drain decides for each trade, listing and offer is in [`docs/trades/drain.md`](../../docs/trades/drain.md), and its lock order in [`docs/locking.md`](../../docs/locking.md).

- The deletes, the trade writes and the cursor advance commit in one web transaction. A crash rolls all of them back, and an overlapping run waits on the cursor lock, then reads past the new `seq`.
- The pin cache `DEL` and the `trade-events` `PUBLISH` run after the commit and are not retried if Redis fails, because the rows are already past the cursor. Keep them after the commit: subscribers must never hear of writes that can still roll back.
- Only one writer appends to `list_event_outbox`, committing in id order: the processor, or locally `bun run simulate` with the processor off. The drain reads `id > seq` and never looks back, so a lower id committed late is skipped forever.
- A row `parseOutboxRow()` can't narrow fails the batch with `MalformedOutboxRowError`, and every retry reads the same row. Until someone fixes it, lists stop clearing, trades stop completing and the watermark stalls.
- A hot-block rollback deletes the `transfer` row but not its outbox row ([`apps/indexer/CLAUDE.md`](../indexer/CLAUDE.md#hot-block-rollbacks)), so a null `transfer.hash` on the left join means rolled back.
- The watermark (`chain_time`) moves only when rows are drained. A quiet chain leaves it behind the clock, and trade deadlines wait for it.
- Pin caches are busted under both the address and the username `pinCacheKey()`, because the web app reads pins under either. Owners of pinned binders whose first page or cover changed are busted too.
- `applyPlan()` keeps what belongs to the token's current owner, because a new owner can add an objekt as soon as it is indexed, up to a minute before the drain reaches its transfer. A list entry, binder slot or cover is theirs when they link the account holding the token; a pin only on that account's own address.

### Purge

- `purgeOutbox()` deletes rows older than 7 days whose id is at or below the applied `seq`. Keep both conditions, because age alone would delete rows a long drain outage never applied.
- An empty batch warns when the cursor is past the outbox's max id, which means the indexer DB was restored or replaced.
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
- Pass 3 closes each listing only after all its due trades have ended, since one live trade keeps it open. Its posters need no extra lock: each is a trade's `from` party, already locked.
- Pass 3 logs an error and stops while the watermark is null. It logs an error and carries on when the watermark trails the clock by more than 10 minutes, which usually means the drain is stuck.
- What each outcome means for the trade and who is notified: [`docs/trades/lifecycle.md`](../../docs/trades/lifecycle.md).

## Shared trade helpers (`src/trades.ts`)

- `endTrade()` and `disputeAtDeadline()` die (`Effect.die`) when their guarded update matches nothing, since the caller holds the lock.
- `endTrade()` returns its trade's listings instead of closing them. The caller runs `closeSpentListings()` once its batch has ended every trade, and inserts the `listing_closed` notifications it returns.
- `insertTradeNotifications()` skips recipients `lockUsers()` didn't return and recipients with an active ban.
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

- A host run reaches the chain only while the `erpc` service is up (`docker compose up erpc`), because only the `processor` and `schedules` containers start it; without it every task that uses `Chain` fails each tick.
- Stop every other copy (dev, or the compose `schedules` service that `DEV_SCHEDULES=true` starts) before `bun run task drain-outbox`, `trade-timers` or `send-notification-emails`, or that copy picks up the rows first.
- `bun test` covers the pure planners. The drain's DB paths are checked by simulating the chain, and its trade decisions are tested in `packages/trades`.

### Simulating the chain

The processor stays off, and `bun run simulate` (`scripts/simulate.ts`) writes chain activity into the local indexer DB.

- `simulate init` sets the cursor's `seq` to the outbox's max id. Run it after restoring either database, or the drain skips the simulated rows. It doesn't touch `chain_time`.
- `simulate transfer --token <id> --to <address> [--at <iso>]` moves the objekt and appends a `transfer` row and its outbox row. `--at` sets the chain timestamp (default now).
- `simulate transferability --token <id> --transferable <true|false>` flips the objekt and appends a `transferability` outbox row.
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
