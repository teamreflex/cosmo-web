# @apollo/auth

Staff roles, the account guards, the market ban and the user-events contract, shared by apps/web, apps/chat, apps/schedules and packages/chat. It is pure code with no I/O; its only dependencies are Better Auth and zod.

| Import                    | Holds                                                                                                                                                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@apollo/auth`            | the access-control `statement`, the four `roles`, `can()`, `parseRole()`, `adminPluginOptions` for the web app's admin plugin                                                                                       |
| `@apollo/auth/guard`      | `isBanActive()`, `canBanUsers()`, `userChangeRefusal()` (ban, unban, set role), `cosmoLinkRefusal()`, protected-domain parsing and `protectionFor()`, `isDemotion()`, `hasDeliverableEmail()`, `hasMailableEmail()` |
| `@apollo/auth/market-ban` | the `marketBan()` Better Auth plugin, `activeMarketBan()`, `tradingRefusal()` (whether a user can start a trade, under either ban) and the values a ban writes                                                      |
| `@apollo/auth/events`     | the `user-events` Redis channel name and the `UserEvent` union                                                                                                                                                      |

- What each role holds, where checks run and how to add a role or permission are in [`docs/auth.md`](../../docs/auth.md).
- How the guards are applied to bans, role changes and COSMO links is in [`docs/auth.md`](../../docs/auth.md#staff-changes-to-accounts) and [`docs/accounts.md`](../../docs/accounts.md#cosmo-links).
- apps/schedules mirrors `isBanActive()` in SQL (`banActive` in `apps/schedules/src/trades.ts`) for its locking reads, so a change to the ban rule changes both.

## Tests

`turbo test --filter @apollo/auth`

- `tests/roles.test.ts` checks every role against every action through both `can()` and a real admin-plugin instance. Its table is written by hand, so a change to a role's grants has to change the test too.
- `tests/guard.test.ts` covers the guards.
- `tests/market-ban.test.ts` covers the ban rules, and through a real instance that a user can neither lift their ban nor read its reason.
