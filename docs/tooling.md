# Tooling

How the monorepo is wired, run locally, linted, formatted and type-checked, plus the conventions and Redis resources the apps share.

## Monorepo

- Workspaces are `apps/*` and `packages/*`. Shared versions live in the root `catalog`, and workspaces depend on them as `catalog:`.
- `better-auth`, `@better-auth/api-key`, `@better-auth/drizzle-adapter` and the `auth` CLI are pinned to one version in the catalog; bump them together.
- `patchedDependencies` patch packages from `patches/`. A patch is keyed by version, so bumping a patched package means regenerating its patch with `bun patch <pkg>` and `bun patch --commit <path>`; `effect` and `@effect/platform-bun` are pinned in the catalog for that reason, and `@subsquid/evm-processor` in `apps/indexer`.

| Package                   | The patch                                                                                                                                                                                                                                     |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@subsquid/http-client`   | removes `compress: true`; why is in [`apps/indexer/CLAUDE.md`](../apps/indexer/CLAUDE.md)                                                                                                                                                     |
| `@subsquid/evm-processor` | sends the subscribed addresses and topics with `eth_getLogs`; why is in [`apps/indexer/CLAUDE.md`](../apps/indexer/CLAUDE.md#rpc)                                                                                                             |
| `@effect/platform-bun`    | `BunRedis` gives a closing subscriber a no-op `onclose` instead of `null`                                                                                                                                                                     |
| `effect`                  | `Jwks.makeRemote` accepts `http:` key-set URLs as well as `https:`, because chat fetches the web app's JWKS over the private network (`AUTH_JWKS_URL`); the response must still come from that exact URL with a 200, so a redirect is refused |

- `bunfig.toml` `[install]`:
  - `linker = "isolated"`: a workspace can only import packages its own `package.json` declares.
  - `minimumReleaseAge` is one day, so a version published less than a day ago won't install (`@types/bun` and `bun-types` are exempt).
  - The Socket scanner checks every install.

| Task                             | Runs first or alongside                                                                                           |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `typecheck`, `test`              | `^typecheck`. Neither runs `i18n`; web's own typecheck needs `turbo i18n` first ([frontend.md](frontend.md#i18n)) |
| `lint`, `format`                 | `^lint`, `^format`                                                                                                |
| `dev` in web, chat and schedules | `with: ["//#services"]`, so each also starts the Docker services                                                  |
| `start` in web                   | `with: ["//#services"]`                                                                                           |
| `dev`, `preview` in web          | also `@apollo/mail#dev`, the react-email preview server on port 3003                                              |
| `db:seed`, `db:seed:staff`       | `//#services`                                                                                                     |

- Run an Effect app either on the host (`turbo dev --filter <app>`) or in Docker through its `DEV_*` flag, never both, because two copies would run the same tasks and consumers.

## Local services

`//#services` is `dotenv -c -- ./start.sh`: with `DEV_SERVICES=true` it runs `docker compose up` for the services below, otherwise it sleeps so `turbo dev` still works without Docker.

| Service             | Host port | Started by                       | Notes                                                                                                 |
| ------------------- | --------- | -------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `postgres-web`      | 5435      | always                           | direct connection, for drizzle-kit (`DATABASE_URL_UNPOOLED`)                                          |
| `pgbouncer-web`     | 5433      | always                           | transaction pooling, for the app (`DATABASE_URL`)                                                     |
| `postgres-indexer`  | 5434      | always                           | direct connection                                                                                     |
| `pgbouncer-indexer` | 5432      | always                           | transaction pooling (`INDEXER_DATABASE_URL`)                                                          |
| `valkey`            | 6379      | always                           | Redis                                                                                                 |
| `floci`             | 9000      | always                           | stands in for R2 and SES; bucket `apollo`, public at `localhost:9000/apollo`, CORS open               |
| `mailpit`           | 8025      | always                           | browser inbox for every email floci captures                                                          |
| `browserless`       | 5000      | always                           | Chromium over CDP for the share-data reCAPTCHA (`CDP_ENDPOINT`)                                       |
| `typesense`         | 8108      | `DEV_TYPESENSE`, `DEV_SCHEDULES` | CORS allows only `http://<VITE_BASE_URL>`; the `schedules` service depends on it                      |
| `erpc`              | 8545      | `DEV_PROCESSOR`, `DEV_SCHEDULES` | `apps/erpc`; Base mainnet at `localhost:8545/main/evm/8453`; `processor` and `schedules` depend on it |
| `processor`         | none      | `DEV_PROCESSOR`                  | `apps/indexer`; applies the indexer migrations on boot, connects to Postgres directly                 |
| `schedules`         | none      | `DEV_SCHEDULES`                  | `apps/schedules`                                                                                      |
| `chat`              | 3001      | `DEV_CHAT`                       | `apps/chat`; reaches the host's JWKS through `host.docker.internal`                                   |

- The web app always runs on the host.
- No service has a restart policy, so containers run only while `//#services` does. Docker's `on-failure` would start any container that last exited non-zero whenever the daemon starts, even one `docker compose` stopped, and browserless, floci, processor, schedules and chat all exit non-zero when stopped. A crashed container, such as the processor after it throws, stays down until you restart `turbo dev`.
- Containers get their database, Redis, R2 and RPC URLs from `docker-compose.yml`, not from `.env`.
- Never run a session `SET` through pgbouncer, because in transaction mode it stays on the shared server connection and every later client inherits it. For read-only checks, connect to Postgres directly with `PGOPTIONS='-c default_transaction_read_only=on'`, or wrap the queries in `BEGIN READ ONLY; … ROLLBACK;`.
- `docker/floci/ready.sh` runs on every floci boot: it creates the bucket and verifies `MAIL_SES_FROM` in `MAIL_SES_REGION`, because SES refuses mail from unverified senders and identities are per region.
- Web and schedules send mail (`@apollo/mail`) into floci only when `MAIL_SES_ENDPOINT` points at it, otherwise to real SES. The compose `schedules` service is always pointed at floci with dummy credentials. Floci keeps a copy at `localhost:9000/_aws/ses` and relays it to mailpit; a failed relay is only logged, so mail missing from mailpit is still in floci.
- Don't turn on `FLOCI_SERVICES_S3_ENFORCE_AUTH`, because it makes the anonymous reads behind `VITE_CDN_URL` need a bucket policy.

## Environment variables

`.env.example` is the inventory. Host processes read the root `.env` then `.env.local` through each workspace's script (`--env-file`, or `bun run env` in web), never from code.

| App                                       | Validated by                                | Notes                                                                                                                            |
| ----------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web` server                         | `apps/web/src/lib/env/server.ts`, at import | an empty string counts as unset; every required variable must be non-empty                                                       |
| `apps/web` browser                        | `apps/web/src/lib/env/client.ts`            | `VITE_*` only, inlined by Vite at build time: restart dev or rebuild after a change                                              |
| `apps/chat`                               | `Config` in each service's `make`           | rules in [`apps/chat/CLAUDE.md`](../apps/chat/CLAUDE.md#running-locally)                                                         |
| `apps/schedules`                          | `Config` in each service's `make`           | the list, and which are optional, is in [`apps/schedules/README.md`](../apps/schedules/README.md#environment)                    |
| `apps/indexer`                            | `apps/indexer/src/env.ts`                   | `DB_URL`, `DB_NAME`, `DB_READ_USER`, `DB_READ_PASS`, `RPC_*`, `ENABLE_OBJEKTS`, `ENABLE_GRAVITY`, `COSMO_PARALLEL_COUNT`, `R2_*` |
| `image:mirror`, serial-estimation scripts | zod at the top of each script               | `INDEXER_DATABASE_URL`, plus `R2_*` for the mirror                                                                               |

- `BETTER_AUTH_SECRET` must be 64 hex characters, because it is also the AES-256-GCM key for OAuth tokens at rest (`encryptToken()` in `auth.server.ts`). Changing it makes stored OAuth tokens unreadable.
- `DATABASE_URL` goes through pgbouncer; `DATABASE_URL_UNPOOLED` is the direct connection drizzle-kit and the migrator need.
- `COSMO_KEY` is only the fallback: the live COSMO encryption key is the `cosmo-key` Redis key (see below).
- `VITE_CHAT_URL` unset turns chat off in the web app.
- `VITE_UMAMI_SCRIPT_INTEGRITY` is the SRI hash of the script at `VITE_UMAMI_SCRIPT_URL`. Each umami release ships a different script, so recompute the hash and rebuild web whenever umami is upgraded. If the hash is stale, browsers refuse to run the script and analytics stop with no visible error. Get the new value with `curl -s <script url> | openssl dgst -sha384 -binary | openssl base64 -A` and prefix it with `sha384-`.
- `.env.example` names the processor's variables `INDEXER_*` (`INDEXER_RPC_RATE_LIMIT`, `INDEXER_ENABLE_OBJEKTS`, …) and eRPC's provider keys `ERPC_*`, and Compose passes each to its container without the prefix.

### Opening the app from another device

The address is part of the build, so to open the app from a phone or a second computer, set these in `.env` to a hostname every device resolves, then rebuild web and restart the services.

| Variable                                           | Value for a host named `<host>` |
| -------------------------------------------------- | ------------------------------- |
| `VITE_BASE_URL`                                    | `<host>:3000`                   |
| `VITE_TYPESENSE_URL`                               | `http://<host>:8108`            |
| `VITE_CDN_URL`                                     | `http://<host>:9000/apollo`     |
| `R2_ENDPOINT`, for the browser's presigned uploads | `http://<host>:9000`            |
| `VITE_CHAT_URL`, `AUTH_AUDIENCE`                   | `ws://<host>:3001`              |
| `AUTH_ISSUER`, `ALLOWED_ORIGINS`                   | `http://<host>:3000`            |

- Everything else keeps `localhost`, because only processes on the same machine read it.
- Discord and Twitter sign-in need `http://<host>:3000/api/auth/callback/<provider>` registered as a redirect URI with each provider.

## Lint

- `lint` runs `bun lint --type-aware --type-check --report-unused-disable-directives-severity=error`, so type errors and stale suppressions also fail lint. `lint:fix` is `bun run lint --fix`.
- `bun lint` reads each workspace's `oxlint.config.ts` and applies oxlint's rules, messages and `oxlint-disable` comments. Its type-aware rules and `--type-check` use the checker behind `bun check`, so lint and typecheck report the same type errors.
- `bun lint` in a directory whose `package.json` has a `lint` script runs that script. Lint one file from anywhere with `bun lint --no-script --type-aware <file>`, which finds the file's workspace config.
- The `oxlint` and `tsrs` dev dependencies serve the editor only, because `bun lint` has no language server: Zed and VS Code show lint through oxlint's, with `tsrs` as its type-aware backend. `oxlint` also types `defineConfig()` in the configs. When the editor and `bun lint` disagree on a rule, `bun lint` is the reference.
- Unused-suppression reporting is a CLI flag in each workspace's `lint` script, because `options.reportUnusedDisableDirectives` is only read from the config the linter loads directly, and the editing hook loads every workspace config as nested.
- Every workspace's `oxlint.config.ts` `extends` the base in `packages/lint/oxlint.config.ts`, which makes the `correctness` category errors: a warning never fails lint.
- `extends` **replaces** the `plugins` array, so a workspace that sets `plugins` repeats the full set. `apps/web` lists the base's plugins plus `react`; trimming it to `["react"]` silently drops the rest.
- `jsPlugins` and `rules` merge with the base, so the `anti-slop` rules still apply in workspaces that add their own JS plugins.
- Effect workspaces add `@effect/eslint-plugin` with `@effect/dprint` off. `apps/web` adds the drizzle and TanStack plugins.
- `no-console` allows only `console.warn` and `console.error`. `apps/web` turns it off for `main.ts`, `instrument.ts` and `scripts/**`.
- Suppress one line with `// oxlint-disable-next-line <rule> -- <reason>`, always naming the rule and the reason. A CLI script that logs may disable `no-console` for the whole file the same way.
- The `anti-slop` rules, what each wants instead, the `SAFETY:` comment rule and how to exempt a directory are in [`packages/lint/README.md`](../packages/lint/README.md).

## Format

- `bun fmt` formats TypeScript, CSS, JSON, YAML and Markdown, configured by `[fmt]` in the root `bunfig.toml`:
  - print width 100, trailing commas
  - imports sorted in three groups: builtin and external, then `@/**` and `@apollo/**`, then relative
  - Tailwind classes sorted in `apps/web/**`, including inside `cn()` calls
  - `ignorePatterns` skips `routeTree.gen.ts`, `apps/web/drizzle/` and the serial-estimation fixtures
- Markdown tables get realigned, so keep ASCII diagrams inside code fences.
- Zed formats on save through `bun fmt --stdin-filepath`. VS Code has no format-on-save, only the `source.fixAll.oxc` action.

## Hooks

- `.githooks/pre-commit` runs `bun lint --no-script --staged --type-aware --fix`, then `bun fmt --staged`; each restages the files it changes. `bun install` points `core.hooksPath` at `.githooks` through the root `prepare` script.
- The hook blocks a commit when a staged file has a lint error `--fix` can't repair or a syntax error, or needs a fix or formatting but also has unstaged changes. Stage the rest, or `git stash --keep-index`.
- The `PostToolUse` hook in `.claude/settings.json` formats and lint-fixes every `.ts` or `.tsx` file an agent edits, and returns the lint errors that remain.
- That hook passes `--no-error-on-unmatched-pattern`, because `bun lint` otherwise exits 1 on a file the lint config ignores, such as a rule under `packages/lint/anti-slop/`.
- Neither hook passes `--type-check` or the unused-suppression flag, so type errors and stale suppressions fail `turbo lint`, not a commit or an edit.

## TypeScript

- Every workspace's `typecheck` is `bun check`, which reports exactly what `tsc` reports for the TypeScript 7 built into the installed Bun (`bun -p process.versions.typescript`).
- Don't add tooling that calls `ts.createProgram()` or `emit()`: the root export of `typescript` holds only the version, and the compiler API is in `typescript/sync` and `typescript/async`.
- `tsc` itself runs in two places: the editor (`js/ts.tsdk.path`) and `apps/indexer`'s `build` (`tsc -p tsconfig.build.json`), which TypeORM needs for its decorator metadata.
- Every workspace extends `@apollo/typescript/tsconfig.bun.json`, which turns on `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride` and the unused-locals checks.

Keep these versions in step when bumping Bun, TypeScript or turbo:

| Tool       | Must match in                                                                                               |
| ---------- | ----------------------------------------------------------------------------------------------------------- |
| Bun        | `packageManager` in `package.json`, `@types/bun` in the catalog, the `oven/bun` tags in `apps/*/Dockerfile` |
| TypeScript | `typescript` in the catalog = `bun -p process.versions.typescript`                                          |
| turbo      | `turbo` in the catalog, the `turbo prune` versions in `apps/*/Dockerfile`                                   |

## Effect conventions

`apps/schedules` and `apps/chat` are Effect programs. The web app uses Effect only through the `ManagedRuntime` in `apps/web/src/lib/server/runtime.server.ts`, for the rate limiter and the job queue.

- A service is a `Context.Service` class with a `make` effect and a `static readonly layer = Layer.effect(this, this.make)`, taking its dependencies through `Layer.provide`. An app composes its layers with `Layer.mergeAll`.
- Read config inside `make` with `Config.*` (`Config.Redacted` for secrets), so a missing variable fails at boot.
- Give each failure mode its own `Data.TaggedError`. Wrap promise APIs in `Effect.tryPromise` with a typed `catch`.
- Drizzle queries through `drizzle-orm/postgres/effect` (`DatabaseWeb`, `DatabaseIndexer`) are effects: yield them and let drizzle's typed errors flow.
- Interrupting a query effect, by a timeout or a shutdown, doesn't cancel the statement: it runs to the end on its connection and the result is dropped, so a timeout never frees a connection sooner.
- `DatabaseWeb.layer()` (`@apollo/services/database-web`) builds a new client on every call, and layers memoize by reference, so an app declares its web DB layer once and reuses that value.
- Provide Redis through the shared `redisLayer` value (`@apollo/services/redis`), not a new `BunRedis` layer, so an app keeps one client.
- A `db` call inside `db.transaction` joins that transaction, because the driver finds it in the fiber's context. What that means for the one-connection schedules clients is in [`apps/schedules/CLAUDE.md`](../apps/schedules/CLAUDE.md).
- The repo runs Effect v4; finding its docs is in [`docs/libraries.md`](libraries.md).

## Redis

Keys and channels that more than one app touches, or that have a rule attached:

| Key or channel                         | Kind                       | Written by                                                | Read by                       | Rule                                                                                                                                                            |
| -------------------------------------- | -------------------------- | --------------------------------------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `trade-events`                         | pub/sub                    | web and schedules, after their transaction commits        | chat                          | `TRADE_EVENTS_CHANNEL`, `tradeUpdateMessage()` in `@apollo/trades`                                                                                              |
| `user-events`                          | pub/sub                    | web (`publishUserEvent()`)                                | chat                          | the `UserEvent` union in `@apollo/auth/events`                                                                                                                  |
| `trade-notifications`                  | job queue                  | web offers                                                | schedules takes               | `@apollo/queue`; only schedules runs the cleanup layer                                                                                                          |
| `pins:v4:<md5>`                        | cache, 1 day               | web `$fetchPins`                                          | web; schedules' drain deletes | always build it with `pinCacheKey()` (`@apollo/util-server`)                                                                                                    |
| `cosmo-key`                            | value, no TTL              | staff, from the admin page                                | web, schedules                | falls back to `COSMO_KEY`; never cache it in a module, because staff rotate it                                                                                  |
| `objekt-stats`                         | cache, 2 hours             | web                                                       | web                           | schedules' `clear-objekt-stats` deletes it hourly; each app writes the key out itself (web in `apps/web/src/lib/functions/stats.ts`), so rename both or neither |
| `processor-head`                       | value, 5 min               | schedules' `sync-processor-head`, every minute            | web system status             | the newest indexed block's ISO timestamp; `processorHeadKey` (`@apollo/util-server`); the web status read goes unavailable 5 min after the task stops           |
| `cosmo:verify:<userId>`                | value, 5 min               | web                                                       | web                           | the pending COSMO link verification code                                                                                                                        |
| `notification-email-cooldown:<userId>` | value, 10 min              | schedules' `send-notification-emails`, after a sent email | schedules                     | while it exists the user's rows stay unclaimed ([cooldown](trades/notification-emails.md#cooldown))                                                             |
| `notice`                               | value, no TTL              | staff                                                     | web                           | the navbar notice                                                                                                                                               |
| rate-limit buckets                     | Effect `RateLimiter` store | web, chat                                                 | web, chat                     | see [Rate limits](#rate-limits)                                                                                                                                 |

- Every other key is web-only: `spotify:access_token` (`apps/web/src/lib/server/events/spotify.server.ts`), and read-through caches made by `remember()` in `apps/web/src/lib/server/cache.server.ts`, which `rg "remember\("` lists.
- `remember()` lowercases its key and `clearTag()` doesn't, so a key you clear must already be lowercase.
- When a cached value's type changes, bump the version in its key (`pins:v4`, `grid-catalog:v3`) or pass `remember()` a schema, so old entries are treated as misses.
- A `remember()` callback returns `uncached(value)` to hand back a result without writing it. The pin cache does so for a username or address with no account, and the profile card for an address with no account and no objekts, because anonymous callers could otherwise fill Redis with one key per made-up input. An empty result for something real, such as an account with no pins, is still cached.

## Rate limits

Web limits are fixed windows consumed through `consumeRateLimit()` in `apps/web/src/lib/server/rate-limit.server.ts`, which throws `ExpectedError("rate_limited")` once a window is spent. Better Auth routes consume theirs in `hooks.before` ([`auth.md`](auth.md#email-addresses)). Chat's limits are in [`apps/chat/CLAUDE.md`](../apps/chat/CLAUDE.md#rate-limits).

| Key                                 | Limit       | Consumed by                                                                                                                       |
| ----------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `listing-post:<user>`               | 10 / 10 min | `$postListing`                                                                                                                    |
| `listing-edit:<user>`               | 20 / 10 min | `$editListing`                                                                                                                    |
| `listing-claim:<user>`              | 10 / 10 min | `$claimListing` and `$counterListingOffer` together, a counter spending it whichever party sends it                               |
| `trade-cancel:<user>`               | 10 / 10 min | `$cancelTrade`                                                                                                                    |
| `trade-cancel-request:<user>`       | 10 / 10 min | `$requestCancel`, `$withdrawCancel`, `$declineCancel` and `$agreeCancel` together, so asking and taking back can't flood the bell |
| `trade-dispute:<user>`              | 5 / 10 min  | `$openDispute`                                                                                                                    |
| `trade-mark-paid:<user>`            | 10 / 10 min | `$markPaid`                                                                                                                       |
| `trade-confirm-payment:<user>`      | 10 / 10 min | `$confirmPayment`                                                                                                                 |
| `trade-accept-substitute:<user>`    | 10 / 10 min | `$acceptSubstitute`                                                                                                               |
| `feedback:<user>`                   | 10 / 10 min | `$leaveFeedback`                                                                                                                  |
| `feedback-remove:<staff>`           | 30 / 10 min | `$removeFeedback` (staff)                                                                                                         |
| `report:<user>`                     | 5 / 10 min  | `$createReport`, and chat's `Report`: one shared budget                                                                           |
| `avatar:<user>`                     | 5 / 10 min  | `$setProfileImage`, because each call crops and uploads an image                                                                  |
| `account-deletion:<user>`           | 3 / 1 hour  | `$requestAccountDeletion`                                                                                                         |
| `cosmo-link-code:<user>`            | 10 / 1 hour | `$generateVerificationCode`                                                                                                       |
| `cosmo-link-target:<cosmo user id>` | 30 / 1 hour | `$generateVerificationCode`, for every caller it would not refuse anyway                                                          |
| `cosmo-link-verify:<user>`          | 10 / 10 min | `$verifyCosmoBio`, because each call can spend a COSMO request                                                                    |
| `cosmo-unlink:<user>`               | 10 / 1 hour | `$unlinkCosmo`                                                                                                                    |
| `cosmo-primary:<user>`              | 10 / 10 min | `$setPrimaryCosmo`                                                                                                                |
| `change-email:<user>`               | 5 / 1 hour  | `POST /api/auth/change-email`, signed in                                                                                          |
| `verification-email:<user>`         | 5 / 1 hour  | `POST /api/auth/send-verification-email`, signed in                                                                               |
| `verification-recipient:<email>`    | 10 / 1 hour | every verification mail to that address; a spent budget skips the send silently ([`auth.md`](auth.md#email-addresses))            |
| `user-search:<ip>`                  | 15 / 1 min  | `$searchUsers`                                                                                                                    |
| `qr-recaptcha:<user>`               | 5 / 1 min   | `$fetchQrTicket`, because each call drives a browserless session                                                                  |
| `qr-ticket:<user>`                  | 60 / 1 min  | `$queryQrTicket`                                                                                                                  |

## Sentry

| Runtime                       | Initialised in                                 | Configured by                                                   |
| ----------------------------- | ---------------------------------------------- | --------------------------------------------------------------- |
| web server                    | `apps/web/instrument.ts`, preloaded by `start` | `VITE_SENTRY_DSN`                                               |
| web browser                   | `apps/web/src/lib/client/sentry.ts`            | `VITE_SENTRY_DSN`                                               |
| web build                     | `sentryVitePlugin` in `vite.config.mts`        | uploads hidden source maps only when `SENTRY_AUTH_TOKEN` is set |
| `apps/indexer`                | `apps/indexer/src/instrument.ts`               | `SENTRY_DSN` (`INDEXER_SENTRY_DSN` through Compose)             |
| `apps/chat`, `apps/schedules` | none                                           | failures go to the logs                                         |

- An empty or missing DSN reports nothing, so local runs stay silent.
- `getRouter()` imports the browser init lazily, so the SDK downloads beside hydration instead of in the entry chunk; errors thrown before it loads go unreported.
- Both web inits send no user info, cookies, bodies or IP headers, and tracing is off.
- What each web runtime drops is in [`docs/errors.md`](errors.md); the indexer's fingerprint and flush rules are in [`apps/indexer/CLAUDE.md`](../apps/indexer/CLAUDE.md).
