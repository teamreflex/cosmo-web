# Trades

Apollo matches people who want to swap objekts and records each swap, but never moves an objekt: each side sends in the COSMO app, and the schedules app's outbox drain sees the transfers on chain and settles the trade.

## A trade from listing to completion

```
  poster: $postListing            a pool of tokens in units, or a payment (a buy listing);
    v                             1-3 options of want rows
  listing: open                   reserves nothing; a token may sit in many open listings
    |
    |  claimer: $claimListing     an option, N units, the tokens each side gives
    +---- a claim or an offer? (claimTerms) ----+
    | claim                                     | offer
    |                                           v
    |                              trade: pending    nothing live, expires in 72h
    |                                | the answerer accepts, re-judged against the listing now
    v                                v                 (or the offer ends: offers.md)
  trade: accepted                 due in 48h; items live, a token in one live trade at a time
    |
    |  each side sends its tokens in the COSMO app to the other's pinned address
    |  chain -> indexer -> list_event_outbox -> drain-outbox marks each item sent
    |
    +-- every item done (sent, another copy accepted, payment confirmed) --> completed
    +-- a party cancels before anything starts, or both agree to ----------> cancelled
    +-- the deadline passes with nothing done or marked paid --------------> timed_out
    +-- a dispute, an app ban, or the deadline with anything done or marked paid -+
                                                                                  v
  trade: disputed                 the clock stops; transfers are still recorded
    +-- staff complete, cancel or extend (back to accepted), or both parties agree to cancel
```

- A direct offer or counter from Trade Matches enters the same `trade: pending` box with `proposed_by = from`, and is accepted the same way ([offers.md](offers.md)).

## Components

| Piece         | Where                                                                                                            | Role                                                                                                   |
| ------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Pure rules    | `packages/trades` ([README](../../packages/trades/README.md))                                                    | Transitions, allocation, refusal reasons, the drain's per-row decisions, windows, caps, feedback rules |
| Tables        | `packages/database/src/web/schema.ts` (`#region Trades`), `types.ts`, `sql.ts`                                   | Listings and trades in `trade_offers`, see [data-model.md](data-model.md)                              |
| Web writes    | `apps/web/src/lib/functions/trade-listings.ts`, `trade-offers.ts`, `trades.ts`, `staff-trades.ts`, `feedback.ts` | Server functions; their transaction helpers are in `lib/server/trades/`                                |
| Chain watcher | `drain-outbox` in `apps/schedules` (`applyTrades`, `breakOffers`)                                                | Applies transfers to trades and listing pools, see [drain.md](drain.md)                                |
| Clock         | `trade-timers` in `apps/schedules`                                                                               | Expires offers, ends offers on closed listings, ends trades past their deadline                        |
| Live updates  | `publishTradeUpdates()` in `lib/server/trade-events.server.ts` and `apps/schedules/src/trades.ts`                | Publishes a changed trade's id on Redis `trade-events` after commit                                    |
| Chat          | `apps/chat`, `packages/chat`                                                                                     | One chat per trade, open from `accepted` onward, see [apps/chat/README.md](../../apps/chat/README.md)  |

- The schedules mechanics (batching, cursor, simulation) are in [apps/schedules/CLAUDE.md](../../apps/schedules/CLAUDE.md).
- Every multi-row trade write follows the lock order in [docs/locking.md](../locking.md).
- Two types are called `TradeEvent`: the stored timeline union in `@apollo/database/web/types` and the input `transition()` takes in `@apollo/trades/lifecycle`.

## Files in this folder

| File                                             | Read it when you change                                                                                                |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| [data-model.md](data-model.md)                   | the trade tables, sides, items, wants, units, `updated_at`                                                             |
| [listings.md](listings.md)                       | a listing from post to close, the composer, the feed, the listing page, claims, offers and counters on listings        |
| [offers.md](offers.md)                           | every offer's states and who hears of them, direct offers and their counters, offer windows, what a refusal may reveal |
| [lifecycle.md](lifecycle.md)                     | trade statuses, party actions, ending a trade, timers' decisions, disputes, bans                                       |
| [drain.md](drain.md)                             | what an on-chain transfer means for a trade, listing or offer                                                          |
| [feedback.md](feedback.md)                       | ratings, the market's notices, where limits live                                                                       |
| [notification-emails.md](notification-emails.md) | which notifications are emailed, the opt-out bits, the email task's claim, release and cooldown                        |

## Where to start

- **A transition rule**: `transition()` in `packages/trades/src/lifecycle.ts` and `tests/lifecycle.test.ts`. Guarded SQL updates take their statuses from `offerTransition()` and `listingTransition()`, so add to those maps instead of hard-coding statuses.
- **What a transfer means**: `decideTransfer()` and `foldTransfers()` in `transfers.ts`, applied by `applyTrades` and `breakOffers` in `apps/schedules/src/functions/drain-outbox.ts`.
- **Windows or limits**: `timers.ts` and `caps.ts`. `CLAIM_WINDOW` applies to claims and accepted offers alike.
- **A listing's terms**: the schemas in `listing.ts`, shared by post and edit, and `checkTerms()` and `insertTerms()` in `lib/server/trades/listings.server.ts`.
- **The listing page or feed**: `lib/server/trades/detail.server.ts` and `feed.server.ts` read, and the verdicts they share with the page are pure in `lib/universal/trade-listings.ts` (`apps/web/tests/listing-viewer.test.ts`). The composer's form rules are in `lib/universal/trade-listing-form.ts` (`tests/trade-listing-form.test.ts`).
- **A timeline event**: the `TradeEvent` union in `packages/database/src/web/types.ts`, its schema in `packages/chat/src/items.ts`, its renderer in `components/trades/trade-events.tsx`, and its strings in all six locales. A new event ships in apps/chat with or before the web app, because chat passes a type it doesn't know on as `{ type }` alone.
- **A notification type**: the end of `tradeTypesAfterRetired` in `types.ts`, which feeds `tradeNotificationTypes` and the `notification_type` pg enum, so it needs a migration (see [docs/migrations.md](../migrations.md)). It is bell-only until it joins `EmailNotificationType` ([notification-emails.md](notification-emails.md#who-is-mailed)).
- **A refusal code**: `tradeErrorCodes` in `lib/universal/errors/trades.ts` and its message in `lib/client/errors/trades.ts`.

## Testing locally

- `turbo test --filter @apollo/trades` runs the pure rules ([packages/trades](../../packages/trades/README.md#tests)).
- `bun run simulate` in `apps/schedules` fakes transfers and transferability changes against the local indexer DB, and `bun run task drain-outbox` or `bun run task trade-timers` applies them once (see [apps/schedules/CLAUDE.md](../../apps/schedules/CLAUDE.md)).
