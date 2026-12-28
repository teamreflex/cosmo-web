# Auth

Better Auth runs inside apps/web at `/api/auth/*`, configured in `apps/web/src/lib/server/auth.server.ts`. COSMO links, public users and account deletion are in [`accounts.md`](accounts.md); reports and the staff audit log are in [`moderation.md`](moderation.md).

## Better Auth setup

- Users sign in with email and password, Discord or X. Sign-up sends a verification email but doesn't require it (`requireEmailVerification: false`); only a verified address gets [notification emails](trades/notification-emails.md#who-is-mailed).
- The adapter comes from `@better-auth/drizzle-adapter/relations-v2` with `advanced.database.joins: true`, so a session lookup reads its user in the same query. Keep the two together: the default entry point builds relations v1 queries, which throw against the `defineRelations` schema once joins are on.
- The adapter runs with `transaction: true`, so email sign-up, OAuth user and account creation, and a password change with session revocation each commit as one transaction. `databaseHooks` `after` callbacks run once it commits. A hook that queries `db` directly reads outside it and can't see that transaction's uncommitted writes.
- No cookie cache is configured, so every request reads `role`, `banned` and `ban_expires` from the user row. A role change or a ban applies from the user's next request.
- `session.freshAge: 0` turns off Better Auth's own fresh-session checks. Account deletion's freshness rule is Apollo's own ([`accounts.md`](accounts.md#account-deletion)).
- A password reset deletes every session of the account (`revokeSessionsOnPasswordReset`), so whoever held one must sign in with the new password. Linked social accounts stay linked.
- `trustedOrigins` holds only `baseUrl()`. A POST that carries cookies must send a matching `Origin` header, or it fails with `MISSING_OR_NULL_ORIGIN` or `INVALID_ORIGIN`.
- OAuth access and refresh tokens are encrypted on write with AES-256-GCM, keyed by `BETTER_AUTH_SECRET` read as hex. Nothing in the repo decrypts them. The secret's format is in [`tooling.md`](tooling.md).

`hooks.before` 404s two plugin route families and limits signed-in calls to two routes that send mail. Verification mail has its own per-recipient cap ([Email addresses](#email-addresses)).

| Path                       | Applies when                          | Effect                         | Why                                                                                                  |
| -------------------------- | ------------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------- |
| `/api-key/*`               | `ctx.request` or `ctx.headers` is set | 404                            | the plugin serves every signed-in user; only header-less server calls may manage keys                |
| `/admin/*`                 | `ctx.request` is set                  | 404                            | server functions call the plugin with the caller's headers, so testing headers would refuse them too |
| `/change-email`            | `ctx.request` is set, with a session  | [rate limit](#email-addresses) | Better Auth's own limit counts per IP and path, so it doesn't bound what one account requests        |
| `/send-verification-email` | `ctx.request` is set, with a session  | [rate limit](#email-addresses) | same                                                                                                 |

### Email addresses

```
  settings form            apps/web (/api/auth)                    mail
  -------------            --------------------                    ----
  POST /change-email --->  hooks.before: change-email:<user>
                           new address already an account's?  ->   nothing sent, same 200
                           email_verified?
                             yes: sendChangeEmailConfirmation ---> current address
                             no:  sendVerificationEmail ---------> new address *
  confirmation link ---->  GET /verify-email (every time it is opened)
                           sendVerificationEmail ----------------> new address *
  verification link ---->  GET /verify-email
                           email = new address, email_verified kept

  * skipped once verification-recipient:<address> is spent
```

- A verified account confirms a change from its current address before the new address is mailed.
- Both links are stateless JWTs signed with `BETTER_AUTH_SECRET`, valid for an hour and for any number of uses, bound to the user and to the address the account held when the change was requested.
- `emailVerification.sendVerificationEmail` is the one callback every verification mail passes through. It skips the send without throwing once `verification-recipient:<address>` is spent, so sign-up and link clicks still succeed and the response doesn't show whether an address is known.
- `consumeAuthRateLimit()` counts signed-in calls to `/change-email` and `/send-verification-email` per account. The per-recipient budget is larger than both, so an account's own requests are refused by these first rather than hidden by the silent cap. Signed-out calls have only Better Auth's per-IP limit and the per-recipient cap.
- A spent per-account budget is a 429, as Better Auth's own limiter answers, and `getAuthErrorMessage()` shows both alike. A limiter store failure refuses the call and goes to Sentry.

### Social sign-in can change the email

- Discord and X run with `overrideUserInfoOnSignIn`, and account linking runs with `allowDifferentEmails`. A sign-in can overwrite `email` and `email_verified`, which decide [account protection](#protected-accounts). This is deliberate.
- Better Auth's Twitter provider gives an account with no confirmed email a placeholder, `<id>@twitter.placeholder.invalid`, which passes `z.email()`. `hasDeliverableEmail()` refuses the `.invalid` TLD, and the `user` create and update `databaseHooks` refuse any email it rejects, so that sign-up fails, and so does a sign-in that would write the placeholder over an existing account.
- An account whose `email` holds a bare X username has no deliverable email. It can sign in with X again once its X email is confirmed, which the sign-in then writes.
- Both refusals reach the [OAuth error page](#oauth-error-page): the hook's `APIError` code (`EMAIL_REQUIRED_ERROR`), and Better Auth's own `email_not_found` when Discord returns no email.

### OAuth error page

A refused OAuth sign-in or account link redirects to `/auth/error` with a code as `error`, which `describeError()` (`routes/auth/error.tsx`) turns into a message.

- The code is a hook's `APIError` code or one of Better Auth's own, such as `state_mismatch` or `account_already_linked_to_different_user`. A code without a case gets a generic message.
- Sign-in passes `errorCallbackURL: "/auth/error"` and linking passes `"/auth/error?flow=link"`. `flow` picks the page's title and its generic message.
- Better Auth keeps that URL in the OAuth state. A callback that can't read its state, because it expired or an earlier load of the same callback URL used it, redirects to `onAPIError.errorURL`: the same page, never with `flow`.
- Better Auth logs nothing when it refuses a link because another user owns the provider account, so that refusal shows only on the page.

### Client-written user fields

Better Auth's `/update-user` and `/sign-up/email` accept every user field marked `input: true`, so any signed-in user can write those fields directly, bypassing the UI.

- People see X everywhere, but the provider id, the `twitter` columns, the `TWITTER_*` env vars and the API's `twitterUrl` keep the name Better Auth and API consumers use.
- `discord` and `twitter` come only from `mapProfileToUser`, so a handle shown on a profile or listing belongs to an account the user signed in with. The `server-only-user-fields` plugin drops them from client requests. They can't be `input: false`, because Better Auth also drops `input: false` fields from `mapProfileToUser`.
- The `username` plugin validates `displayUsername` only when a `displayUsernameValidator` is set. The `server-only-user-fields` plugin drops any `displayUsername` a client sends and copies the validated `username` into it instead.
- `currency` hints at the user's country, so only the viewer's own payload carries it. It needs an async check no Better Auth validator can run, so the `server-only-user-fields` plugin strips it from client requests and `$updateSettings` writes it after `assertSupportedCurrency()`, through `auth.api.updateUser` with headers but no request.
- `name` and `image` are core fields, which Better Auth stores at any length because no field validator runs on them.
- `name` is filled from the OAuth profile, so the `server-only-user-fields` plugin drops it from `/update-user`.
- Email sign-up must send a `name`, and the form sends the username. `signUpNameSchema` refuses one over 50 characters with `INVALID_NAME`.
- `image` is never stored. Nothing reads it, so the `user` create and update `databaseHooks` write null over whatever a client or a provider's profile sends.
- Better Auth puts no length limit on `email` either. `hasDeliverableEmail()` refuses an address over 254 characters, which the `user` `databaseHooks` apply to [every write](#social-sign-in-can-change-the-email).
- `emailNotifications`, the email opt-out mask, stays client-writable, so its validator (`emailNotificationsSchema` in `@apollo/trades/notifications`) admits only masks of defined bits.
- `avatar` is `input: false`, which refuses it from clients, from `mapProfileToUser` and from `auth.api.updateUser`, so a [profile picture](accounts.md#profile-pictures) is only ever written through Drizzle.

## Schema generation

The Better Auth tables and the `user_role` enum live in `packages/database/src/auth.ts`, which is hand-tuned: citext usernames, custom indexes, `mode: "date"` timestamps. `bun run auth:generate` (apps/web) writes straight over it.

When a plugin adds tables or columns:

1. Run `bun run auth:generate`.
2. Note the new tables and columns, then `git restore packages/database/src/auth.ts`.
3. Copy in only the new tables and columns by hand, re-adding foreign keys and `mode: "date"` timestamps.
4. Generate a migration ([`migrations.md`](migrations.md)).

- `user.role` is the `user_role` pg enum, `NOT NULL DEFAULT 'user'`. It rejects Better Auth's comma-joined multi-role form.
- The enum's values mirror `roleNames` in `@apollo/auth`. `$setRole` writes a `Role` into the column, so the two can't drift without a compile error.

## Roles and permissions

Roles and the access-control `statement` are defined once in `packages/auth/src/index.ts` ([`packages/auth/README.md`](../packages/auth/README.md)). Each role holds every permission of the roles ranked below it.

- A tester holds exactly what a user holds. A moderator adds reports, disputes and feedback, and an admin everything else.
- What `trade: read-chat`, `read-chat-global`, `message` and `write-chat-global` each open is in [`apps/chat/README.md`](../apps/chat/README.md#who-may-do-what).
- Signed-out visitors are checked as `user`.
- Never set `adminUserIds` in `adminPluginOptions`, because it bypasses every permission check.
- Impersonation and session management are absent from the statement, so no role can be granted them. apps/chat also refuses impersonated sessions.
- Better Auth types `session.user.role` as `string`. Narrow it with `parseRole()`, which maps unknown and comma-joined values to `"user"`. Rows read through Drizzle are already typed by the enum.

## Where permissions are checked

The server function check is the authoritative one. Route guards and UI checks only decide what to show.

```
  browser             apps/web
  -------             ------------------------------------------------------------
  navigate -------->  route beforeLoad
                        /admin layout  can(role, ADMIN_SHELL_PERMISSIONS)  else redirect /
                        admin page     requirePermission(anyOf)            else notFound()
  render ---------->  useHasPermission()(perms)
                        role from GetAccount; hides links, protects nothing

  server fn ------->  authenticatedMiddleware   session + user row
                      staffMiddleware(perms)    parseRole + can(), else "forbidden"
                      guardUserChange()         bans, unbans, set role only

  /api/auth/* ----->  hooks.before              /admin/*, /api-key/* -> 404
                                                mail routes -> rate limit
```

- Staff don't need a COSMO link. Chain `cosmoMiddleware` after `staffMiddleware` only when the handler needs the caller's primary address.
- How `requirePermission()` gates routes is in [`tanstack.md`](tanstack.md#gating).
- `ADMIN_SHELL_PERMISSIONS` (`components/admin/permissions.ts`) is `report: read`, so users and testers never see the admin shell.

## Staff changes to accounts

Both bans, lifting either one and set role each run `guardUserChange()` (`lib/server/staff-users.server.ts`) before anything else. It loads the target (`user_not_found`) and applies `userChangeRefusal()` from `@apollo/auth/guard`:

| Refusal          | When                                                                            |
| ---------------- | ------------------------------------------------------------------------------- |
| `protected_user` | the target is a [protected account](#protected-accounts), whoever the caller is |
| `self_ban`       | the caller bans themselves (unbanning themselves is allowed)                    |
| `self_demotion`  | the caller lowers their own role (same or higher is allowed)                    |

A new staff action that changes an account's access runs `guardUserChange()` too. The guard runs before the admin plugin is called, because the plugin's own refusals aren't `ExpectedError`s.

### Protected accounts

- `PROTECTED_EMAIL_DOMAINS` is an optional comma-separated list of email domains. Matching is exact and case-insensitive: `team-reflex.com` matches neither `sub.team-reflex.com` nor `evil-team-reflex.com`.
- An account is protected when its email is on a listed domain and `email_verified` is true. Only a verified email counts, because sign-up doesn't require verification and anyone could otherwise register a protected address.
- Protection follows the account's current email, which a [social sign-in can overwrite](#social-sign-in-can-change-the-email).
- `protectionFor()` returns null for roles that can place neither ban (`canBanUsers()`), so nobody without ban rights can map out which accounts are protected. The report detail's `protected` flag uses it.

### Ban

`$banUser` (`lib/functions/staff-users.ts`) writes the ban itself instead of calling the plugin, so the ban and its trade sweep commit in one transaction (`banAndSweep()`).

```
  $banUser (user: ban)
    guardUserChange: protected_user | self_ban
    +-- one transaction ---------------------------------------------------------+
    | lock the user + every counterparty to notify FOR NO KEY UPDATE, id order   |
    | re-read trades and offers (one may have landed while the ban waited)       |
    | the acting admin has a live trade with the user?   -> ban_trade_party      |
    | user: banned, ban_reason, ban_expires (null = permanent)                   |
    | sweep trades, listings and offers (docs/trades/lifecycle.md)               |
    | staff_audit user:ban; resolve open reports on the linked target            |
    +----------------------------------------------------------------------------+
    after commit
      deleteUserSessions -> session.delete.after per live session -> disconnect
      publish banned ----------------------------------------------> user-events
      publish each disputed trade and ended offer -----------------> trade-events

  next sign-in   ban active -> BANNED_USER
                 ban lapsed -> the plugin clears banned (no audit row, no event)
```

- Treat a ban as active only when `isBanActive()` (`@apollo/auth/guard`) holds, never on `banned` alone.
- `ban_trade_party` exists because the ban would put the admin's own trade on hold under a dispute they filed. Another admin bans the user instead.
- Sessions are deleted after the commit. If that step fails, the user stays signed in until banned again.
- The ban reason is staff-only. The banned user only ever sees the generic `BANNED_USER` message.
- Which reports a ban resolves is in [`moderation.md`](moderation.md).

### Market ban

A market ban stops a user starting trades. They stay signed in, and the trades they already have carry on. It is independent of a full ban, and a user can be under both.

```
  $banFromMarket (user: market-ban)
    guardUserChange: protected_user | self_ban
    +-- one transaction (banFromMarket(), lib/server/market-ban.server.ts) ------+
    | lock the user + every proposer to notify, as the full ban does             |
    | user: market_banned_at, market_ban_expires (null = permanent)              |
    | remove open listings, close pending offers (docs/trades/lifecycle.md)      |
    | staff_audit user:market-ban; resolve open reports on the linked target     |
    +----------------------------------------------------------------------------+
    after commit
      publish each ended offer ------------------------------------> trade-events

  $liftMarketBan   clears the columns and writes user:market-unban in one transaction
  a timed ban      lapses on its own; the columns stay until the next ban or a lift
```

- The `market-ban` plugin declares the columns and holds the rules on them. It has no endpoints, because Better Auth never shares its transaction and an endpoint called inside ours would wait on the user row we hold.
- Its fields are `input: false`, so a user can't lift their own ban through `/update-user`.
- The reason is stored only in the ban's audit row, because a market-banned user still reads their own user row through their session.
- `tradingRefusal()` is the one rule for whether a user can start a trade: `forbidden` under a full ban, `market_banned` under a market ban. Judge a user with it wherever a trade can start or they can become a party to one, and with `isBanActive()` everywhere else.
- The columns are on `user` rather than in a table of their own because a trade write that waited on the user's lock re-reads only that row, so a ban joined from another table would be the one from before the wait.
- The user is told they're banned and until when (`CurrentUser.marketBan`, `MarketBanAlert`), never why.
- Where staff read a user's past bans is in [`moderation.md`](moderation.md#the-report-page).

### Set role

- Admins find the account on `/admin/accounts` through COSMO's user search, so an address nobody has linked has no role to change.
- Open tabs keep the old role's UI until they reload, while the server already enforces the new role.

## User events

Changes that must end a user's chat streams are published as JSON on the Redis channel `user-events`. The channel name and the `UserEvent` union are in `@apollo/auth/events`; the subscriber side is drawn in [`apps/chat/README.md`](../apps/chat/README.md).

| Publisher (apps/web)                                                          | Event          | apps/chat                  |
| ----------------------------------------------------------------------------- | -------------- | -------------------------- |
| `databaseHooks.session.delete.after`, per deleted session that hadn't expired | `disconnect`   | ends the user's open calls |
| `deleteAccount()`                                                             | `disconnect`   | ends the user's open calls |
| `$banUser`                                                                    | `banned`       | ends the user's open calls |
| `$setRole`, when the role changed                                             | `role-changed` | ends the user's open calls |
| `$unbanUser`                                                                  | `unbanned`     | ignores it                 |

- Publish only after the change commits.
- The session hook covers sign-out, revoked sessions, password changes and resets, and a ban's `deleteUserSessions()`. A Redis failure there goes to Sentry rather than throwing, because the session is already gone.
- A user row's foreign key cascade deletes sessions without Better Auth's hooks seeing it. Code that deletes sessions that way publishes `disconnect` itself, as `deleteAccount()` does.
- If chat misses an event while it resubscribes, the chat token's lifetime bounds how long a stream outlives it.

## Chat tokens

apps/chat verifies short-lived JWTs from the `jwt` plugin. The chat side (verification, the session, ban and role read) is in [`apps/chat/README.md`](../apps/chat/README.md).

- The browser fetches a token from `GET /api/auth/token` with its session cookie. Public keys are served at `/api/auth/jwks`.
- Keys are Ed25519. The payload carries `sub` (user id) and `sid` (session id), never the role.
- `aud` is the origin of `VITE_CHAT_URL` (or `baseUrl()` when unset) and `iss` is `baseUrl()`.
- `expirationTime` is the duration string `` `${CHAT_TOKEN_LIFETIME_SECONDS}s` ``, because the plugin reads a number as an absolute `exp`.
- Private keys sit in the `jwks` table, encrypted under `BETTER_AUTH_SECRET`. Rotating the secret makes them undecryptable and `/token` fails, so clear the `jwks` rows when you rotate it.
- `/api/auth/token` responses carry `Cache-Control: no-store` (`routes/api/auth/$.ts`), so no cache between the browser and the server keeps a token.
- The chat origin isn't a trusted origin, because chat never calls Better Auth with cookies.

## API keys

Admins issue keys for the public API routes (`routes/api/v1/**`). The admin functions are in `lib/functions/api-keys.ts`, gated by `site: manage`.

- The plugin's HTTP routes are blocked in `hooks.before` ([Better Auth setup](#better-auth-setup)); leaving the client plugin out of `lib/client/auth.ts` protects nothing on its own.
- Create a key with `auth.api.createApiKey({ body: { userId, ... } })` and no headers. Headers switch the plugin to client mode, which ignores `userId`, and `hooks.before` would 404 the call anyway.
- List, update and delete keys with Drizzle on the `apikey` table, because the plugin's own endpoints are scoped to the caller's session. The owner column is `reference_id`.
- `rateLimit: { enabled: false }` is deliberate. The plugin's default of 10 verifications per day per key would break polling consumers.
- `enableSessionForAPIKeys` is off. `verifyRequestApiKey()` (`lib/server/api-key.server.ts`) returns a boolean, so a key carries no identity or permissions into the route.

## Testing locally

- `bun run db:seed:staff` (apps/web) seeds an admin, a moderator, a member and two traders. Every password is `password` and every email is verified. Each run resets ban state.
- The seeded member and traders get COSMO links inserted directly, without `cosmo_link_audit` rows; the admin and the moderator have none.
- Trader B links a second account, so local testing has a user with several links.
- curl `POST`s to `/api/auth/*` with a cookie jar must send `Origin` set to the origin of `VITE_BASE_URL`.

## Adding a role or permission

A new action:

1. Add it to `statement` in `packages/auth/src/index.ts` and grant it to roles.
2. Add a row to the hand-written table in `packages/auth/tests/roles.test.ts`.

A new role:

1. Add it to `roles`, `roleNames` and `roleRanks` (`src/guard.ts`). Keep each rank holding everything the ranks below it hold, because `isDemotion()` relies on it.
2. Add the value to the `user_role` enum in `packages/database/src/auth.ts` and generate a migration.
3. Add its label to `lib/client/roles.ts` in all six locales.
4. Add its column to the role table in `roles.test.ts`.
