# TanStack: routing, data fetching and server functions

How `apps/web` uses TanStack Start, Router and Query. Library APIs are in their own docs (see [libraries.md](libraries.md)); this file holds the repo's conventions.

## Request path

```
  URL load, or <Link> hover/click (defaultPreload: "intent")
        |
        v
  routes/*.tsx   validateSearch (zod .catch) -> loaderDeps -> context() -> beforeLoad
        |        beforeLoad: throw redirect() or requirePermission() -> notFound()
        |
        |  loader({ context, deps })
        |    await queryClient.query({ ...opts, staleTime: "static" })   needed to render
        |    void queryClient.query(opts).catch(noop)                     streamed
        v
  lib/queries/*.ts     queryOptions, queryFn: ({ signal }) => $fetchX({ signal, data })
        |
        |  in-process during SSR, an HTTP RPC from the browser
        v
  lib/functions/*.ts   createServerFn({ method }).middleware([...]).validator(schema)
        |              .handler: indexer reads, then db.transaction(tx => ...)
        |              helpers from lib/server/*.server.ts, refusals throw ExpectedError
        v
  SSR: setupRouterSsrQueryIntegration dehydrates the cache and streams late queries
        |
        v
  component: useSuspenseQuery(the same options) under <ErrorBoundary><Suspense>
        |
        +-- mutation: useMutation -> $doX (POST) -> onSuccess: invalidate (see below)
```

## Process wiring

| File                    | What it sets up                                                                                                                                                                                                              |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/start.ts`          | Sentry request and function middleware, the error-masking function middleware ([errors.md](errors.md)), CSRF middleware for server functions only, the session request middleware, the `ExpectedError` serialization adapter |
| `src/server.ts`         | The server entry: Paraglide's locale middleware wrapped in Sentry's fetch wrapper; imports the server env schema so a bad env stops the server at startup                                                                    |
| `src/router.tsx`        | `getRouter()`: the `QueryClient` (default `staleTime` 5 min), router defaults, CSV `stringifySearch`, the CSP nonce, a lazy import of client Sentry, the SSR-query integration                                               |
| `src/routes/__root.tsx` | `staleTime: Infinity`, so its loader reruns only on `router.invalidate()`; prefetches the account, artists, filter data, notice, system status and a signed-in viewer's unread count                                         |
| `main.ts`               | The production server (`bun run start`, `turbo preview`): static files, `/health`, the per-request CSP, the request body limit                                                                                               |
| `vite.config.mts`       | Plugin order, route code splitting, the client's chunk groups and import-protection deny list; imports both env schemas so a bad env fails the build                                                                         |

- `defaultPreloadStaleTime: 0` because Query is the caching authority; the router never serves its own cached loader result.
- `handleRedirects: true` lets a `redirect()` thrown inside a query or mutation navigate.
- Vite plugin order: `devtools()` before `tanstackStart()`, because the devtools source-line injection must match between SSR and client or dev hydration fails. `sentryVitePlugin` stays last so it sees the final bundle.
- A new external image, media, script or `connect` origin goes in `buildContentSecurityPolicy()` in `apps/web/main.ts`. Vite dev serves no CSP, so a missing origin only breaks a production build.
- `maxRequestBodySize` in `apps/web/main.ts` is 1 MB, because uploads go to the bucket by presigned URL and never through the app. Vite dev sets no limit, so a 413 only shows in a production build.
- `main.ts` and `migrate.ts` may import only packages, because the Dockerfile copies neither's imports from `src`. A helper moved there works in `turbo preview` and crashes the container at boot.

## Routes

- File names: `$id` for params, `@{$username}` for the profile prefix, `route.tsx` for a layout. Page-local components (`RouteComponent`, `PendingComponent`, `ErrorComponent`, `NotFoundComponent`) sit at the bottom of the route file. `routes/market/trades.tsx` is a typical route.
- `src/routeTree.gen.ts` is generated; never edit it.
- The router plugin splits a route's `component`, `errorComponent` and `notFoundComponent` into lazy chunks. Everything else in a route file (`validateSearch`, `loader`, `head`, `beforeLoad`, `pendingComponent`) and what it imports ships in the `app` chunk every page downloads, so those parts should import only queries, schemas, helpers and skeletons. `pendingComponent` stays in `app` so a skeleton shows the moment a navigation starts.
- A module imported by both the entry and a lazy chunk ships whole in the entry, along with what it imports. So a route's skeleton lives in its own file (`listing-feed-skeleton.tsx`), never in the page component's module, or it drags the whole page into `app`.
- `validateSearch` uses Zod with `.default().catch()`, so a bad URL falls back instead of erroring. Shared parsers are in `lib/universal/parsers.ts`.
- Filters live in the URL, not component state (`hooks/use-cosmo-filters.ts`). Arrays serialise as CSV (`?member=HeeJin,SeoYeon`) through `stringifySearch()`, and each field's `castToArray()` splits them back.
- `head` uses `defineHead()` from `lib/meta.ts` (title, canonical, `denyRobots`, embeds).
- Per-route `staleTime`: 15 min on public landing and list routes; `Infinity` on `gravity/$artist/$id` and most admin routes.
- `ssr: "data-only"` runs the loader on the server and renders the component only on the client (`routes/@{$username}/trades.tsx`, which groups transfers by date on the client).

### Gating

- Signed-out visitors on an account page: `beforeLoad` reads `currentAccountQuery` and throws `redirect({ to: "/" })`.
- Staff pages: `beforeLoad` calls `requirePermission(role, anyOf)` from `hooks/use-has-permission.ts`, and admin routes set `notFoundComponent: AdminNoAccess`.
- `requirePermission()` throws `notFound()`, not an error, because SSR answers a thrown route error with a 500.
- Roles and permissions themselves are in [auth.md](auth.md).

## Loaders

- Data the page needs: `await context.queryClient.query({ ...options, staleTime: "static" })`. It blocks only when nothing is cached, and a failure reaches the route's `errorComponent`.
- Data that can stream in: `void context.queryClient.query(options).catch(noop)`, with `noop` from `@tanstack/react-query`. The SSR-query integration streams it when it resolves.
- Infinite queries use `queryClient.infiniteQuery` the same way.
- A loader never awaits a server function directly, because `loaderDeps` reruns it on every filter change. Data that depends only on path params goes through a query keyed by them (`gravityDetailsQuery` in `routes/gravity/$artist/$id.tsx`).
- `"static"` returns cached data even after `invalidateQueries`, and invalidation refetches only queries a component subscribes to. A query that only loaders read and a mutation can change is read with its own `staleTime` instead of `"static"`, so the next loader run refetches it once invalidated (`objektListDetailQuery` in `lib/queries/lists.ts`).
- `query()` applies the options' `select`, so the loader sees what `useSuspenseQuery` returns.
- `ensureQueryData`, `prefetchQuery` and `fetchQuery` (and their infinite variants) are deprecated, and `typescript/no-deprecated` is a lint error.
- Components read page data with `useSuspenseQuery` / `useSuspenseInfiniteQuery`. Plain `useQuery` is for lookups the user triggers (search comboboxes, QR sign-in), not page data.
- An optional widget (navbar notice, notifications badge) has its query prefetched in a loader and reads it with `useSuspenseQuery` inside `<ErrorBoundary fallback={null}><Suspense fallback={null}>`. `components/navbar/notice.tsx` is the reference.

### Loader and component sync

A prefetch only helps when the component subscribes with exactly the key the loader fetched; any drift re-suspends on the client.

- Build shared `queryOptions` once in the route's `context()` option and read them from the loader's `context` and `useRouteContext()`. `routes/@{$username}/route.tsx` is the reference: its `index.tsx` loader awaits `pinsOptions`, and `hooks/use-profile.ts` subscribes to the same object.
- `context()` runs before `beforeLoad` and reruns only when params or deps change. It isn't serialized and child routes inherit it, so options holding functions are fine there.
- `loaderDeps` lists only the search params the loader reads, because the loader reruns whenever deps change (`routes/@{$username}/index.tsx` strips `serial`, `locked` and `binder`).
- Key by the route param, not by a value resolved from fetched data, because a profile opened by address resolves to a username and would split the cache. When a key must use resolved data, the component reads that value from loader data.

## Server functions

- Every `createServerFn` lives in `lib/functions/`, is named `$verbNoun`, and is GET for reads and POST for writes. A read whose input can outgrow a URL is POST too, because a GET carries its input in the query string (`$fetchRangeMatchCounts`).
- Written as `createServerFn({ method }).middleware([...]).validator(schema).handler(...)`. Existing files mix the order of `.middleware` and `.validator`; leave them be.
- Validators are Zod 4. A shared schema lives in `lib/universal/schema/`, exports the schema and its inferred type, and doubles as the form's resolver ([frontend.md](frontend.md#forms)). Small reads use an inline `z.object`.
- Server-only helpers go in a companion `lib/server/<domain>.server.ts` (see [module boundary](#client-and-server-module-boundary)).
- A handler that touches both databases follows [database.md](database.md#crossing-the-databases): indexer reads first, then one `db.transaction`. Helpers called both inside and outside a transaction take `DbOrTx`.
- Users returned to other viewers are shaped with `toPublicUser()`; the rules are in [accounts.md](accounts.md).
- A handler may `throw redirect(...)` after a write (the list functions in `lib/functions/lists.ts`), which `handleRedirects` turns into a navigation.
- Return values are serialized; raw Postgres aggregates arrive as `BigInt` and break that ([database.md](database.md)).

| Middleware (`lib/server/middlewares.ts`) | Adds to `context`                                                                                                      | Refuses with                        |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `sessionMiddleware` (request)            | `getSession()`, one lazy lookup per request                                                                            | nothing                             |
| `authMiddleware`                         | `session`, possibly null                                                                                               | nothing                             |
| `authenticatedMiddleware`                | `session`                                                                                                              | `not_signed_in`                     |
| `cosmoMiddleware`                        | `session`, `cosmo`: the primary link's `{ address, username }`; `cosmoLinks`: every link, primary first, from one read | `not_signed_in`, `cosmo_not_linked` |
| `staffMiddleware(permissions)`           | `session`, `role`                                                                                                      | `not_signed_in`, `forbidden`        |

- `sessionMiddleware` runs once per request from `start.ts`, so the server functions a page render calls in-process share one session lookup, and each browser call makes its own.
- A function middleware that reads a request middleware's context lists it in `.middleware([...])`, because the context is only typed that way. Start skips a request middleware that already ran for the request, so the two share one context.

| Helper                                                               | Use                                                                                                                                                              |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `remember(key, ttl, fn, schema?)` in `cache.server.ts`               | Redis cache; with an Effect `Schema`, a cached value that fails to decode counts as a miss. A key built from caller input follows [tooling.md](tooling.md#redis) |
| `cacheHeaders({ cdn, browser, tags })` in `cache.server.ts`          | `Cache-Control` and `Cache-Tag` for API route responses                                                                                                          |
| `consumeRateLimit({ key, limit, window })` in `rate-limit.server.ts` | Throws `ExpectedError("rate_limited")` once the window is spent                                                                                                  |
| `getRequestSignal()`, `getClientIp()` in `request.server.ts`         | The request's abort signal and the client IP for rate-limit keys                                                                                                 |

## API routes

- `routes/api/**` are HTTP routes declared with `server: { handlers: { GET } }`.
- They parse params with Zod. Public ones set caching through `cacheHeaders()`. A `routes/api/v1/**` route never does, because its answer is only for a caller with a key.
- The `s-maxage` from `cacheHeaders()` does nothing on a new route until the CDN has a cache rule for that path.
- `routes/api/v1/**` is the public API: every route authenticates with `verifyRequestApiKey()` ([auth.md](auth.md)).
- Start answers a method that a route has no handler for by rendering the page, with a 200. Every v1 route therefore has an `ANY` handler from `methodNotAllowed()`, and `routes/api/v1/$.ts` answers unknown paths, so consumers always get JSON.
- [api.md](api.md) documents the public API for the people who call it. A change to a v1 route's path, parameters or response updates its input and output types there in the same change.
- The `Api*` response types in `lib/server/public-api.server.ts` are a contract with code outside the repo, so they only ever gain fields.
- `routes/api/v1/transfers.ts` holds back the newest `FEED_DELAY_SECONDS`, because a consumer keeps whatever a page gave it and the indexer can still roll those blocks back ([`apps/indexer/CLAUDE.md`](../apps/indexer/CLAUDE.md#rpc)).
- It reads the indexer's `idx_transfer_timestamp_id`; without that index every page sorts the whole `transfer` table.

## Mutations and invalidation

```
  mutation succeeded: what changed?

  +- the signed-in user's own account (username, email, password, socials, link)
  |     -> invalidateQueries({ queryKey: the query holding it })
  |        router.invalidate() as well when a loader returns it directly
  |
  +- who is signed in (email sign-in or sign-up, account deletion, a session found ended)
  |     -> removeViewerQueries(queryClient)
  |        invalidate or zero currentAccountQuery, then router.invalidate()
  |        (OAuth sign-in and sign-out reload the page instead)
  |
  +- domain data under a key prefix (tradesKey, tradeListingKey, ["admin", ...])
  |     -> invalidateQueries({ queryKey: prefix }) through a hook that fans out
  |        to every dependent prefix: useInvalidateTrade(), useInvalidateListing()
  |
  +- one cached entity that must update instantly (binder edits)
        -> optimistic, see useBinderMutations() in hooks/use-binder-mutations.ts
           scope: { id }  changes reach the server in order
           onMutate       cancelQueries, snapshot, setQueryData
           onError        restore the snapshot, toast, invalidateQueries
           onSuccess      invalidateQueries, not awaited
```

- `router.invalidate()` reruns loaders, but a loader's `query()` returns cached data unless it is stale, and a `staleTime: Infinity` or `"static"` query never goes stale, so invalidate the query itself.
- A mutation that changes what the current page's loader returned calls `router.invalidate()` as well, because loader data only updates when the loader reruns (`components/lists/update-list.tsx`).
- A mutation whose server function answers with a `redirect()` invalidates in `onMutate`, because the redirect navigates before `onSuccess` runs and the page it lands on would read the cache first.
- The optimistic `onSuccess` doesn't await its invalidation, because the next change in the scope would wait on the refetch.
- `removeViewerQueries()` (`lib/queries/core.ts`) removes every query whose answer depends on the viewer although its key doesn't name them. A new query like that goes under one of its prefixes or into the function, because one tab reuses the `QueryClient` across sign-ins.
- A link, unlink or primary switch refreshes what names the viewer by their links through `useInvalidateLinks()` (`hooks/use-invalidate-links.ts`), which also posts on a `BroadcastChannel` (`lib/client/links-channel.ts`). The browser's other tabs hear it and refresh the same way, so their account pickers fall back to an account still linked.
- A tab the broadcast can't reach, as on another device, keeps its stale links until it reloads: a write for an account unlinked there is refused `cosmo_not_held` or `cosmo_not_linked` and toasts like any other refusal.

## Client and server module boundary

Start's import protection replaces `*.server.*` files with mocks in client bundles. Nothing else keeps server code out of the browser.

| Directory                                                                                             | Ships to the browser                      | May import from `lib/server` |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------- | ---------------------------- |
| `components/`, `hooks/`, `providers/`, route components, `lib/queries`, `lib/client`, `lib/universal` | yes                                       | `import type` only           |
| `lib/functions/*.ts`                                                                                  | an RPC stub; the handler body is stripped | yes                          |
| `lib/server/`, `routes/api/**`                                                                        | no                                        | yes                          |

- A file that exports `createServerFn` or `createMiddleware` is plain `.ts`, never `.server.ts`, because the client needs the RPC stub and the middleware chain. That is why `lib/server/middlewares.ts` has no `.server`.
- Never re-export from a `.server` file (`export { x } from "./foo.server"` is blocked); consumers import from the source.
- `lib/server/db/index.ts`, `lib/server/db/indexer/*` and `middlewares.ts` match no protected pattern. They stay out of the client only because no browser-reachable file imports their values.
- `vite.config.mts` denies `@apollo/image/server` and `@apollo/image/avatar` on the client, because the first writes to R2 with Bun APIs and the second loads sharp.
