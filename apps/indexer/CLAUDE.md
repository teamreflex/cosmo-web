# apps/indexer

A Subsquid `EvmBatchProcessor` that follows MODHAUS' objekt, COMO and gravity contracts on Base and writes the indexer database, which is the source of truth for ownership. [README.md](README.md) has the overview and how to run it, [`docs/cosmo.md`](../../docs/cosmo.md) the domain concepts, and [`docs/database.md`](../../docs/database.md) how other apps read this database.

## Data sources

Every source is subscribed from `COSMO_START_BLOCK` in `src/processor.ts`, decoded in `src/parser.ts` and handled in `src/main.ts`.

| Source                                                             | Kind                             | Becomes                                                             |
| ------------------------------------------------------------------ | -------------------------------- | ------------------------------------------------------------------- |
| `Addresses.OBJEKT` `Transfer`                                      | log                              | `transfer`, `objekt`, `collection`, outbox `transfer` row           |
| `Addresses.OBJEKT` `isObjektTransferable`                          | contract read                    | `objekt.transferable` of a minted objekt                            |
| `Addresses.OBJEKT` `batchUpdateObjektTransferability`              | [operator call](#operator-calls) | `objekt.transferable`, outbox `transferability` row                 |
| `Addresses.COMO` `TransferSingle` / `TransferBatch`                | log                              | `como_balance`, `transfer.como` of a mint ([Mint COMO](#mint-como)) |
| `Addresses.GRAVITY` `Voted`                                        | log                              | `vote` with `candidate_id` null                                     |
| `Addresses.GRAVITY` `Revealed`                                     | log, then its transaction        | `vote.candidate_id` ([Reveals](#reveals))                           |
| objekt `RoleGranted(OPERATOR_ROLE)`; all three proxies' `Upgraded` | log                              | nothing; an unreviewed one stops the indexer                        |

- A log that can't be decoded stops the indexer (`parseOrStop` in `src/logs.ts`, fingerprint `indexer-log-decoding-failed`), and so does a reveal or operator call that can't be read. The restart fetches the batch again, which fixes a damaged RPC answer; a log that keeps failing means `src/abi` doesn't match the contract.
- Pick an event's logs with `isEvent()`, never `event.is()`, because `.is()` also compares the number of topics and drops the logs of a contract that changed which fields are indexed.
- Addresses are lowercased with `addr()` at parse time; never store a raw address.
- `vote` holds the votes of every chain COSMO has run on ([how a poll's rows are found](../../docs/cosmo.md)). The processor writes `CHAIN` (`src/processor.ts`) on its votes and reveals only that chain's rows.

## Feature flags

- `ENABLE_OBJEKTS` gates transfers, transferability and COMO balances. `ENABLE_GRAVITY` gates votes and reveals. The operator and upgrade check runs whatever they say.
- The processor subscribes to every source and advances its height whatever the flags say, so blocks processed with a flag off are never revisited for that data.

## A batch

Everything in a batch runs in one Subsquid transaction and commits together with the new height.

```
  eRPC --> EvmBatchProcessor: blocks since the last height
  assertLogsComplete   an empty block its header can't clear -> asked by hash, THROW
  assertContractsReviewed   unknown operator grant or upgrade -> Sentry fatal, THROW
  parseBlocks        transfers | operator calls | como | votes | Revealed logs; undecodable -> THROW
                          |
  [ENABLE_OBJEKTS]        v
  startSerialBatch   batch starts <= last height? hot-block rollback: clear tops, frontier
  +-- per chunk of COSMO_PARALLEL_COUNT transfers -------------------------------+
  |  moveRemintedObjekts  mint of a stored token: move its owner, drop it        |
  |  fetch v3 metadata for every transfer (retries up to 5 min); meanwhile       |
  |  read isObjektTransferable for the mints at the batch's last block           |
  |    any failure -> Sentry fatal, flush, THROW: the batch rolls back, the      |
  |                   process exits, the same blocks are redone on restart       |
  |  loadCollections, loadObjekts  one read each for the chunk's stored rows     |
  |  handleCollection  create or refresh from metadata                           |
  |  handleObjekt      new: serial 0, read transferable / known: owner, received |
  |  numberNewObjekts  serial_reservation, estimates, renumber stored digital    |
  |  mirrorImages      R2; a failure never fails the batch                       |
  |  upsert collection -> objekt -> transfer                                     |
  |  insert list_event_outbox  type=transfer, mints excluded                     |
  +------------------------------------------------------------------------------+
  transferability    fetch operator bundles and receipts by hash, read the updates;
                     set objekt.transferable, insert outbox type=transferability
  COMO balances      chunks of 2000; loadBalances reads a chunk's stored rows, applyTransfer
                     does from -= value, to += value; skip Addresses.*
                          |
  [ENABLE_GRAVITY]        v
  votes              one vote row per Voted log
  reveals            fetch each Revealed log's transaction, match its reveal call;
                     offset + i = position in the poll's (block_number, log_index)
                     order; reads the votes from the first position to the last and
                     only fills a null candidate_id
  commit: rows + height; objekt triggers update collection_stats and the leaderboard
```

## Metadata

- Every transfer fetches `/bff/v3/objekts/nft-metadata/{id}`, not only mints, because collections are discovered and refreshed from metadata. A COSMO outage halts all indexing, plain ownership changes included.
- `normalizeV3` in `packages/cosmo` maps v3 into the v1 shape, and v3 lacks several fields:

| Field                 | Stored from v3        | Consequence                                                                             |
| --------------------- | --------------------- | --------------------------------------------------------------------------------------- |
| `objekt.serial`       | `0`                   | `numberNewObjekts` estimates it for objekts minted after the cutoff                     |
| `objekt.transferable` | never                 | v3 has no such field; the objekt contract is read ([Transferability](#transferability)) |
| `backImage`           | `""`                  | `handleCollection` keeps a stored back image; a v3-era collection has none to mirror    |
| `contract`            | zero address          | new collections carry no contract address                                               |
| `textColor`           | `#000000`             | set once on create; staff can correct it                                                |
| `accentColor`         | the background colour | set once on create; staff can correct it                                                |

## Transferability

The objekt contract sets `isObjektTransferable` at mint and changes it through `batchUpdateObjektTransferability`. Neither emits an event, and metadata doesn't carry the flag.

| Objekt               | `transferable` comes from                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------- |
| minted in this chunk | `readTransferability` (`src/transferability.ts`): `isObjektTransferable` through Multicall3 |
| already stored       | `handleTransferabilityUpdates`, from each [operator call](#operator-calls) to the contract  |

- The read is pinned to the batch's last block, because a batch applies its transferability updates after its transfers: the state at that block is what the batch commits, even when a mint and an update to the same token share a batch.
- It is pinned by block hash with `requireCanonical`, so a hot block is never answered from another fork.
- It runs while the chunk's metadata is fetched, so it adds no round trip to the chunk.
- A chunk's mints go in one `eth_call`, so `COSMO_PARALLEL_COUNT` bounds its size; 500 calls in one `aggregate3` is known to work.
- `handleObjekt` throws on a token the store doesn't know whose transfer isn't a mint, because a token's first transfer is its mint and nothing else was read.
- A stored objekt is never re-read, because one locked after its mint doesn't transfer again and so never reaches a chunk: only an operator call reports a lock.
- A failed read throws under the [error rules](#errors), with the Sentry fingerprint `indexer-transferability-read-failed`. It is not retried here, because the processor's RPC client already retries connection errors and rate limits.

## Mint COMO

`readMintComo` (`src/mint-como.ts`) sets `transfer.como` on every mint from the COMO logs of its transaction. What the amount says about a mint is in [`docs/cosmo.md`](../../docs/cosmo.md#reprint-series).

- 0 means no COMO was minted with the objekt. Null means the transfer isn't a mint, or that it was stored before the column existed.
- A COMO log only counts in the objekt's own transaction, because about four in ten COMO payouts, such as the monthly grants, come without an objekt.

## Operator calls

`reveal` and `batchUpdateObjektTransferability` are open only to accounts holding `OPERATOR_ROLE`, which MODHAUS runs as ERC-4337 smart accounts: the call sits inside an EntryPoint `handleOps` transaction, where no filter on `to` and selector finds it.

| Route                                                            | Found by                                                    | Read from                           | Known to have run by  |
| ---------------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------------- | --------------------- |
| user operation of an operator account, bundled by the EntryPoint | `UserOperationEvent` whose `sender` is in `OPERATORS`       | the bundle's input, fetched by hash | the event's `success` |
| transaction straight to the objekt contract                      | `addTransaction` on `Addresses.OBJEKT` and the selector     | the block's own transaction         | its receipt, by hash  |
| transaction straight to an operator account                      | `addTransaction` on `OPERATORS`, `execute` / `executeBatch` | the block's own transaction         | its receipt, by hash  |
| call routed through any other contract                           | nothing                                                     |                                     |                       |

- `OPERATORS` (`src/processor.ts`) lists every account holding the role on the objekt contract, because an account missing from it has its updates dropped silently.
- `assertContractsReviewed` (`src/operators.ts`) throws on a `RoleGranted(OPERATOR_ROLE)` to an account outside `OPERATORS` (fingerprint `indexer-unknown-operator`): add the account and redeploy. Nothing is lost, because a grant lands in an earlier block than the account's first call.
- It throws on an `Upgraded` log of an `UPGRADEABLE` proxy whose implementation isn't in `REVIEWED_IMPLEMENTATIONS` (`indexer-contract-upgraded`), because a new implementation can change any signature in `src/abi`. Check the ABIs against it, then add it.
- An account's calls are read from SimpleAccount v0.8's `execute` and `executeBatch` only (`forwardedCalls` in `src/calls.ts`); every operator bundle on Base mainnet calls `execute`.
- A successful operator user operation with any other input throws (`indexer-operator-call-decoding-failed`), because one of its unreadable calls may be an update.
- A direct call needs a receipt because anyone can send a reverting one to the objekt contract or to an operator account.
- A fetched transaction or receipt must come from the block the batch saw it in, so a hot block is never answered from another fork. A failed fetch throws (`indexer-transaction-fetch-failed`).
- Updates apply in chain order: `parseOperatorCalls` sorts a block's calls by transaction index, then log index.
- The two `addTransaction` filters are why every block is fetched with its transactions, which is most of the processor's bandwidth.
- `ENTRY_POINTS` (`src/abi/erc4337.ts`) is EntryPoint v0.8, the only one operator accounts on Base mainnet have used. An operator account on any other EntryPoint is invisible.

## Reveals

A `Revealed` log has a poll's running total of revealed votes but no candidates: those are in the calldata of the `reveal` call that emitted it.

- `readReveals` fetches each log's transaction by hash, and `matchReveals` (`src/calls.ts`) looks for `reveal` calls to gravity among everything `transactionCalls` reads from its input.
- A log claims the one call whose `tokenId`, `pollId` and `offset + data.length` equal its own values, so a reverted reveal or another poll's reveal in the same bundle is never applied.
- A log with no such call throws (fingerprint `indexer-reveal-decoding-failed`). That is what a new kind of wrapper around the call looks like.
- Reveals don't depend on `OPERATORS`, because the log finds the transaction whoever sent it: gravity's operator grants aren't watched, and a new reveal-only account needs no change here.

## RPC

The processor reads Base only through eRPC ([`apps/erpc/README.md`](../erpc/README.md)).

| Setting            | Value       | Why                                                                                                   |
| ------------------ | ----------- | ----------------------------------------------------------------------------------------------------- |
| `RPC_RATE_LIMIT`   | 30 a second | the head takes about 6 (one fetch per 200 ms block), the rest is catch-up; eRPC has no cap of its own |
| `RPC_FINALITY`     | 400 blocks  | 80 seconds on Base. Size it by time: hot blocks only cost `hot_change_log` rows                       |
| `maxBatchCallSize` | 1           | only a lone request gets HTTP 429 when every upstream is rate limited; a batch always gets 200        |
| `requestTimeout`   | 25 seconds  | eRPC gives up after 30 with a JSON-RPC error, so the client has to give up first                      |

- The Subsquid client retries connection errors and HTTP 408, 429, 502, 503 and 504 without limit, and exits on any JSON-RPC error. The last two settings keep eRPC's failures on the side it retries.
- Calls from the batch handler go through `ctx._chain.client.call`, so they share the rate limit and the retries.
- The processor trails the chain by about 10 seconds: Subsquid polls the head every 5, and eRPC reports a head a few seconds old.
- apps/web's transfer feed serves only transfers older than `FEED_DELAY_SECONDS` (`apps/web/src/lib/server/public-api.server.ts`), which has to stay longer than the time `RPC_FINALITY` covers.
- The root `patches/@subsquid%2Fevm-processor@1.31.0.patch` makes ingestion send the subscribed addresses and topic0s with `eth_getLogs`, because stock Subsquid downloads every log on the chain and filters locally.
- Subsquid's own `filterLogsOnNode` setting can't replace the patch, because it skips hot blocks and any processor that calls `addTransaction`.
- The patch skips Subsquid's logs-bloom check on a filtered answer, which is legitimately empty for most blocks; [Empty log answers](#empty-log-answers) catches an endpoint that answers before it has the block.
- It falls back to an unfiltered request whenever a subscription could need other logs: a log request without an address, `transactionLogs`, or `logs` on a transaction or trace request. Don't add one.
- Don't select a receipt field (`status`, `gasUsed`, …) on transactions, which fetches every block's receipts, or set `transaction: true` on a log request, which needs full-transaction blocks.

## Empty log answers

An endpoint that answers the filtered log query before it has a block returns nothing for it, which reads the same as a block with no COSMO activity.

- `assertLogsComplete` (`src/log-check.ts`) runs first in every batch and proves every block that arrived with no logs. A block that arrived with any was answered by a node that had it.
- The header's `logsBloom` settles most of them without a request, because a bloom never misses what was logged.
- An entry of `LOG_REQUESTS` the bloom can't rule out is asked again with `eth_getLogs` by block hash, which a node without that block answers with an error, never an empty list. That is about 10 requests a minute at the head.
- A log found that way, or a check that can't finish, throws (fingerprint `indexer-log-check-failed`) and the batch is fetched again.
- Add a log subscription to `LOG_REQUESTS` (`src/processor.ts`), never as an `addLog` of its own, because the check only covers that list.
- An entry with an empty topic list matches nothing and is never asked about, because a node reads an empty list in a query as "any topic".

## Writes and the store

- `ctx.store.upsert` writes every mapped column of the instance. An edit made by someone else between the processor's load and its upsert is overwritten, and image mirroring can stretch that window to minutes.
- Outbox rows are `insert`ed, never upserted, because Postgres generates their bigserial id.
- `collection`, `transfer`, `como_balance` and `vote` ids are `randomUUID()` stored as `varchar(36)`, because Subsquid casts ids to text and a `uuid` column breaks. `objekt.id` is the token id as varchar.
- The chunk buffers (`Map`s in `main.ts`) start as every stored row the chunk changes, loaded up front, and let repeated tokens, collections and COMO holders in one chunk see each other's changes before the upsert.
- Load a buffer after the chunk's metadata has arrived, never while it is being fetched, because an edit made between the load and the upsert is overwritten.
- A buffer holds nothing the chunk doesn't change, because the upsert writes all of it.

Who writes each `collection` column decides whether an edit survives:

| Columns                                                                                                                          | Written by                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `season`, `member`, `members`, `artist`, `collection_no`, `class`, `como_amount`, `on_offline`, `thumbnail_image`, `front_image` | the processor, from metadata on every transfer: a staff edit lasts until the next transfer   |
| `back_image`                                                                                                                     | the processor, only when metadata has one                                                    |
| `contract`, `created_at`, `collection_id`, `slug`, `text_color`, `background_color`, `accent_color`                              | the processor on create only; staff edit the colours at `/admin/collections`                 |
| `front_image_version`, `back_image_version`                                                                                      | `mirrorImages`, and staff re-mirrors at `/admin/collections`                                 |
| `unobtainable`, `has_audio`, `front_media`, `band_image_url`                                                                     | staff only (`/admin/collections`, `/admin/bands`); `handleCollection` must never assign them |

## Hot-block rollbacks

Blocks newer than `RPC_FINALITY` are hot, and Subsquid restores its pre-block snapshot of every entity they touched when the chain reorganises.

| Written by                                                                  | On rollback                                                                                                                          |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| store upserts of `objekt`, `collection`, `transfer`, `como_balance`, `vote` | restored, including serials `renumberStored` wrote through the store                                                                 |
| a hand edit to a row a hot block touched                                    | reverted to the snapshot                                                                                                             |
| trigger tables (`collection_stats`, `collection_owner`, `progress_*`)       | stay correct, because the restore's writes fire the triggers                                                                         |
| `list_event_outbox` inserts                                                 | not removed: Subsquid's hot-block change log records an insert by entity id, and a bigserial row has no id until Postgres assigns it |
| `serial_reservation` (raw SQL)                                              | not reverted                                                                                                                         |
| `tops` and `frontier` in `src/serials.ts`                                   | cleared by `startSerialBatch`                                                                                                        |
| R2 images                                                                   | kept; harmless, because objects are keyed by a hash of the source URL                                                                |

The drain spots a rolled-back transfer by its missing `transfer` row (see [`docs/trades/drain.md`](../../docs/trades/drain.md)).

## Errors

- Never skip or log-and-continue on work whose absence leaves a wrong row, because a committed batch is never reprocessed: a skipped transfer leaves its objekt with a stale owner for good.
- Throwing is safe: Subsquid rolls the batch back, exits, and redoes the same blocks on restart.
- Before throwing, settle every call (`settleAll()` in `src/errors.ts`) and log `failed/total` with the ids, so one bad item and a COSMO outage can be told apart.
- Capture one Sentry event with a fixed `fingerprint` and the first rejection as `cause`, so every failed batch lands in one issue and alerts count batches.
- Flush before the throw, because Subsquid exits on the way out and drops queued events: `fatal()` captures and flushes, so throw what it returns.
- Log-and-continue is only for work that leaves nothing wrong behind: a transferability update for an unknown objekt, and image mirroring.
- Sentry initialises only when `SENTRY_DSN` is set (`src/instrument.ts`).

## Image mirroring

`mirrorImages` (`src/images.ts`) mirrors each side of a chunk's collections through `@apollo/image` (see [its README](../../packages/image/README.md)) before the collection upsert.

- A side is mirrored when its source URL is non-empty and its stored version differs from `objektImageRef(...).version`.
- Four mirrors run at a time, each capped at 60 seconds, and success sets the version on the instance the upsert writes.
- A failure is logged and sent to Sentry (fingerprint `indexer-image-mirror-failed`); it never fails the batch.
- A broken source image gets a one-hour cooldown. Any other failure opens a five-minute breaker that skips all mirroring. Both live in memory only.
- A null version makes readers fall back to COSMO's URL.

## Serial numbering

`numberNewObjekts` (`src/serials.ts`) numbers each chunk's new objekts with `@apollo/serial-estimation`. The model is in [`docs/cosmo.md`](../../docs/cosmo.md#serials).

- Digital mints update `serial_reservation` first: a jump of `RESERVATION_MIN_GAP` or more above `frontier` opens a range, and a late mint below it splits the stored range it lands in (`splitReservation()`).
- Only objekts minted after `SERIAL_CUTOFF` get a serial. A digital mint above its collection's cached top counts on from it; anything else is estimated from the whole collection.
- A late digital mint shifts every stored objekt above it. `renumberStored` writes those through the store in token-id order, the order apps/schedules writes in, so overlapping row locks can't deadlock.
- Renumbered serials are also set on the chunk's buffered instances, because the chunk's upsert would otherwise write the old serial back.
- Stored physicals and coupon sets are never renumbered here; apps/schedules' `recompute-serials` repairs them.
- Reads use the store's `EntityManager` (`ctx.store["em"]()`) with raw SQL, because `Store` can't select single columns or scan id ranges.
- `objekt.id` is varchar, so `tokenIdCondition()` queries token-id ranges per digit count (`tokenIdRanges()`); only ids of equal length compare in numeric order as text.
- `loadReservations` is one of three reservation loaders; [`packages/serial-estimation/README.md`](../../packages/serial-estimation/README.md) lists them and the steps they share.

## Outbox

`list_event_outbox` feeds apps/schedules' `drain-outbox`, and its `transferability` rows also tell `decide-reprints` which objekts a grid locked (see [`apps/schedules/CLAUDE.md`](../schedules/CLAUDE.md)).

- The processor only appends: a `transfer` row for every transfer except mints, and a `transferability` row for every known token a transferability call updated.
- `collection_id` holds the collection slug, not its UUID. The drain doesn't read it: it clears list entries and pins by token id.
- Ids follow processing order: within a batch, every transfer row precedes every transferability row, whatever the on-chain order.
- `CHK_list_event_outbox_type` is `NOT VALID`: it checks each type's columns on new rows without scanning old ones.

## Trigger-maintained tables

The processor never writes these; triggers on `objekt` and `collection` do.

| Table                                                            | Migration                        | Holds                                                                                  |
| ---------------------------------------------------------------- | -------------------------------- | -------------------------------------------------------------------------------------- |
| `collection_stats`                                               | `1791327933173`, `1797894862422` | objekt, spun and transferable counts per collection; a row exists while it has objekts |
| `collection_owner`, `progress_leaderboard`, `progress_histogram` | `1792234623962`                  | copies per owner, progress counts and the rank histogram                               |

- The leaderboard tables exclude the `Welcome` and `Zero` classes, unobtainable collections and `Addresses.SPIN`.
- A change to a collection's member, season, `on_offline`, class or `unobtainable` moves its owners' counts.
- For a full reindex from the start block: disable the leaderboard triggers, reindex, truncate the three tables, then re-run the backfill in migration `1792234623962`.
- `collection_market_stats`, `member` and `reprint_decision` belong to apps/schedules (`sync-market-stats`, `sync-members`, `decide-reprints`).

## Schema changes

1. Edit the table's TypeORM model in `src/model/generated/`, if it has one.
2. Write a migration in `db/migrations/` named `{timestamp}-Data.js`, with `up()`, `down()` and a short comment saying why (what an index speeds up, what a column is for).
3. Mirror the change in `packages/database/src/indexer/schema.ts`, which apps/web, apps/schedules and the serial-estimation scripts read through Drizzle.
4. Run `turbo typecheck` and `turbo lint`.

- Only tables the processor reads or writes through `ctx.store` have a model. The trigger-maintained tables, `serial_reservation`, `serial_confirmation` and apps/schedules' tables exist in the migrations and the Drizzle mirror alone.
- The store loads the entities `src/model/index.ts` exports, so a new model must be exported from `src/model/generated/index.ts`.
- Migrations are written by hand. `squid-typeorm-migration apply` is the only migration command in use; `bun run start` runs it, which is also how a fresh local indexer database gets its schema.
- Add check constraints on big tables as `NOT VALID`, which holds for new rows without scanning old ones (`1791627703101-Data.js`).
- Relation properties are typed `Relation<T>`, because the models import each other circularly and the ESM build's decorator metadata otherwise throws a TDZ `ReferenceError` at startup.
- The runner applies every pending migration in one transaction, so `CONCURRENTLY` and long backfills run by hand first and the migration ships as an idempotent record ([`docs/migrations.md`](../../docs/migrations.md#one-transaction-per-release)); `1792234623962` shows the pattern.
- Per-table autovacuum settings are set by a migration; [`docs/migrations.md`](../../docs/migrations.md#autovacuum-settings) has the reason for each.

## Runtime quirks

- The root `patches/@subsquid%2Fhttp-client@1.10.1.patch` removes `compress: true`, which Bun's fetch reads as "gzip the request body" and RPC nodes reject with `-32700`. Re-create it when bumping the package.
- `@subsquid/evm-processor` is pinned to an exact version because its `eth_getLogs` patch ([RPC](#rpc)) is keyed by it. Re-cut the patch against `lib/ds-rpc/rpc.js` when bumping.
- `squid_processor_base` is the processor's state schema. `squid_processor` holds the height Abstract stopped at and is never read.
- `glob`, `lru-cache` and `path-scurry` are direct dependencies only to pin Bun-compatible versions; nothing imports them, so keep them when pruning.
- `pg`, the driver TypeORM loads at startup, is installed only through the dev dependency `@subsquid/typeorm-codegen`, so keep that package when pruning.
- `bun run build` uses `tsc -p tsconfig.build.json`, because the TypeORM models need decorator metadata emit.
- `DB_NAME`, `DB_READ_USER` and `DB_READ_PASS` are required by `src/env.ts` but never read.

## Where to start

- New on-chain source: an entry in `LOG_REQUESTS` or an `addTransaction` in `src/processor.ts`, decoder in `src/parser.ts`, handler in `src/main.ts`, then the schema change steps.
- The indexer stopped on an operator grant or an upgrade: [Operator calls](#operator-calls).
- A reveal or operator call arrives in a shape `src/calls.ts` can't read: add the decoder there with the transaction's calldata as a fixture in `tests/`.
- New collection column from metadata: `normalizeV3` in `packages/cosmo`, `handleCollection`, then the schema change steps.
- Serial rule change, coupon set or claim block: [`packages/serial-estimation/README.md`](../../packages/serial-estimation/README.md).
- Mark a collection unobtainable: [`docs/cosmo.md`](../../docs/cosmo.md#unobtainable-collections).
