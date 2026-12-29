# @apollo/trades

The trade system's pure rules, shared by `apps/web`, `apps/schedules`, `apps/chat` and `packages/mail`: no database, Redis or network access, so the rules production can reach are unit-tested here. How the system fits together is in [docs/trades/overview.md](../../docs/trades/overview.md).

## Modules

| Export            | Holds                                                                                                                                                                                                                                                                                               |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `./lifecycle`     | `transition()`, `partyAction()`, the offer and listing transition maps, `listingUnits()`, `listingClosing()`, `closingListings()`, `listingAcceptance()`, `claimTerms()`, `tradeState()`, `tradeListingId()`, `nextStep()`, `owedAtDeadline()`, each side's part (`tradeParts()`, `listingParts()`) |
| `./transfers`     | the drain's decisions for a batch of transfers (`foldTransfers()`) and `itemStatus()`                                                                                                                                                                                                               |
| `./allocate`      | fitting tokens to want rows (`allocate()`, `allocateUnits()`, `fillsExactly()`, `listingOfferRefusal()`), what a listing still needs (`listingUnitsLeft()`, `stillNeeded()`), and which rows a live trade counts toward after an edit (`creditTokens()`)                                            |
| `./assignment`    | `validateAssignment()`, which checks a claimer's per-row token lists                                                                                                                                                                                                                                |
| `./holdings`      | why a token can't be offered (`tokenRefusal()`, `tokenRefusals()`, `firstRefusal()`) and `pickSerials()`                                                                                                                                                                                            |
| `./listing`       | the Zod input schemas for listings, claims, offers and counters                                                                                                                                                                                                                                     |
| `./payment`       | payment amounts in minor units: the input schemas, `numeric(14,2)` conversion, `parsePaymentItem()`, `formatPayment()`                                                                                                                                                                              |
| `./notifications` | which notification types are emailed, their opt-out bits in `user.email_notifications` and the account page's categories                                                                                                                                                                            |
| `./range`         | the range filter and range row schemas, `matchesRange()`, `matchesRanges()` and `collapseWholeGroup()`                                                                                                                                                                                              |
| `./composer`      | the listing composer's row helpers, and splitting what the poster needs into trades (`splitTotals()`, `stepPerTrade()`)                                                                                                                                                                             |
| `./timers`        | windows, the bump limit, `isTimedOut()`, `extendedDeadline()`, `bumpLimitEnd()`, `DRAIN_CURSOR_NAME`                                                                                                                                                                                                |
| `./caps`          | listing limits                                                                                                                                                                                                                                                                                      |
| `./feedback`      | who may rate a trade, whether a rating is scored                                                                                                                                                                                                                                                    |
| `./events`        | the Redis `trade-events` channel and its message                                                                                                                                                                                                                                                    |
| `./disputes`      | `disputeWebhookRequest()`, the staff Discord message for a new dispute: who opened it, what each party sends, and links to the report and trade                                                                                                                                                     |

## Contracts between apps

- The web app and the schedules app both end trades and offers in guarded SQL updates. They take statuses from `offerTransition()` and `listingTransition()` and decide outcomes with `transition()` and `listingClosing()`, so both apps move a trade the same way.
- Both apps publish `tradeUpdateMessage()` on `TRADE_EVENTS_CHANNEL` after their transaction commits, and apps/chat subscribes to it.
- Both apps post a new dispute to the staff Discord webhook with `disputeWebhookRequest()`, after the dispute commits ([docs/moderation.md](../../docs/moderation.md#disputes)).
- `DRAIN_CURSOR_NAME` names the `list_drain_cursor` row whose `chain_time` both apps judge deadlines against.

## Tests

- `turbo test --filter @apollo/trades` runs `tests/`.
- The property test in `tests/assignment.test.ts` draws inputs from `seeded()` in `tests/generate.ts`, a seeded PRNG, so a failing run reproduces from its seed.
- What earns a test is in [docs/testing.md](../../docs/testing.md).
