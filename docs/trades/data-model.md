# Trade data model

The trade tables live in `packages/database/src/web/schema.ts` under `#region Trades`; their CHECK constraints encode most of the rules below, so read a constraint's predicate before relaxing it.

## One table, two kinds

- `trade_offers.kind = 'listing'` is a listing. `kind = 'trade'` is everything else: a claim's trade, a direct offer, a counter or an offer on a listing.
- An offer is a trade that starts `pending`. Accepting it moves the same row to `accepted`.
- Each kind has its own status list (`listingStatuses` and `tradeStatuses` in `types.ts`), enforced by `trade_offers_status_chk`.
- A listing has no `to` side: `trade_offers_listing_chk` keeps `to_user_id`, `to_address`, `parent_id`, `deadline_at`, `accepted_at` and `expires_at` null.

## Sides

| Row                                                 | `from` | `to`      | `proposed_by`             |
| --------------------------------------------------- | ------ | --------- | ------------------------- |
| listing                                             | poster | none      | null                      |
| claim's trade                                       | poster | claimer   | null (it starts accepted) |
| offer on a listing, or the claimer's counter on one | poster | claimer   | `to`                      |
| the poster's counter on a listing                   | poster | claimer   | `from`                    |
| direct offer or counter                             | sender | recipient | `from`                    |

- `proposed_by` stays set after the offer ends. The proposer may withdraw; only the other side (the answerer) may accept, decline or counter.
- A row from a listing has the poster on `from` and the claimer on `to` whoever proposed it; only a direct counter swaps its offer's sides ([offers.md](offers.md#direct-offers-and-counters)).
- A pending row with `proposed_by = to` must have items from a listing; `proposed_by = from` may have them or not. `tradeState()` throws on `to` off a listing, so an insert path that writes one breaks every read of that trade. The pending `TradeState` carries only `proposedBy`; whether it came from a listing is `tradeListingId()`.
- `from_address` and `to_address` are pinned when the row is created, each to one of its party's linked COSMO accounts: the one the poster posted from, the claimer claimed as or the sender sent from, and for a direct offer's recipient the one holding the objekts it asks for ([offers.md](offers.md#direct-offers-and-counters)).
- Nothing rewrites a pinned address: a primary switch, an unlink or a relink never redirects a trade, and the drain compares transfers only against these addresses ([drain.md](drain.md#rules)).
- Every recheck asks whether the party still holds the pinned address (`heldAddress()`, `holdsAddress()`), never whether it is their primary.
- Parties are matched by user id. `from_user_id` and `to_user_id` go null when an account is deleted, which a live trade blocks (`liveTradesBlocker()` in `lib/server/trades.server.ts`).
- A write scoped to one of a user's accounts, such as an unlink, matches a side by its user id and its pinned address together (`addressParty()`).

## Items (`trade_offer_items`)

| Item                                              | `offer_id`  | `listing_id`             | Can be `live` | Can get `left_at` |
| ------------------------------------------------- | ----------- | ------------------------ | ------------- | ----------------- |
| listing pool row                                  | the listing | null                     | never         | yes               |
| poster's pick on a trade                          | the trade   | the listing it came from | yes           | no                |
| poster's payment on a trade                       | the trade   | the listing it came from | never         | no                |
| claimer's token, or either side of a direct offer | the trade   | null                     | yes           | no                |

- A claimer's token on a trade from a listing with [needs](#needs) names the want row it fills in `want_id`, for an offer the row it fills once accepted (`recheckListingOffer()`); every other item leaves it null (`trade_offer_items_want_chk`).
- A trade's items are copies, so editing the listing never changes a trade. `tradeListings()` and `tradeListingId()` find a trade's listing through `listing_id` on any of its items; a trade from a buy listing has only the poster's payment to carry it, so `tradeListings()` gives that listing no tokens.
- Every item copies its collection's indexer values (slug, artist, member, members, collection_no, season, class, on_offline), so the feed filters without crossing databases. `members` holds every member the collection names ([cosmo.md](../cosmo.md#members)), and the member filters match on it.
- `live` is true only on an accepted or disputed trade's items, and is set in the same statement as the status change.
- `trade_offer_items_live_token_idx` (`UNIQUE (token_id) WHERE live`) keeps a token in at most one live trade. It is the last guard for every race on a token. A write that sets `live` goes through `refuseLiveClash()`, which turns the clash into a named refusal instead of a 500.
- A pool row that leaves (given in a completed trade, or gone from the poster) gets `left_at` and stays as the listing's history. Every pool read filters `left_at IS NULL`, and `trade_offer_items_left_chk` lets only pool rows leave.
- An objekt whose receiver accepted another copy keeps the pinned token in `token_id`, so `live` and the pool still mean that token. `substitute_token_id` and `substitute_from` name the copy and the address it came from, and `transferred_at` and `tx_hash` are the copy's transfer. `trade_offer_items_substitute_idx` lets one transfer settle at most one item as a copy.
- A completed trade's pick leaves the pool even when its receiver accepted another copy, unless that copy was one of the same pool's rows, which the drain's break already took out (`leavingPicks()`). Either way the pool loses exactly the one copy given.
- A pending offer's items are never live and reserve nothing.
- `trade_offer_items.token_id` is an integer and the indexer's ids are text: convert at the boundary, as [docs/database.md](../database.md) describes.

## Wants (`trade_listing_wants`)

| Kind      | Matches                                                                                                                                                                                          | Stored as                                                                                                                                       |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `exact`   | `count` copies of one collection                                                                                                                                                                 | the collection's values on the row                                                                                                              |
| `range`   | `count` objekts where some range matches, and a range matches when every narrowed column holds the objekt's value, its member column one of the members the collection names (`matchesRanges()`) | 1 to `MAX_RANGE_CLAUSES` ranges in `trade_listing_want_ranges`, one array per column; an empty array matches anything, at least one is narrowed |
| `choice`  | `count` objekts in any mix of 2 to `MAX_CHOICE_OPTIONS` named collections, each once on a listing with [needs](#needs)                                                                           | the collections in `trade_listing_want_options`                                                                                                 |
| `payment` | nothing: it prices one unit (see [Payments](#payments))                                                                                                                                          | `amount` (null when the listing only takes offers) and `currency`, at most one per option (`trade_listing_wants_payment_idx`)                   |

- Each row has an `option`, 0 to `MAX_LISTING_OPTIONS - 1` with no gaps: the claimer gives one option, every row in it at its count. A listing with one option has every row at 0 and reads as a listing without options.
- `listingOptions()` (`lib/universal/trade-listings.ts`) groups the rows by option once and prices each option's payment; claims, offers and their rechecks take `options[n]` and judge it as they would a listing of that one option.
- A trade from a listing stores the option it gave in `trade_offers.listing_option`; other trades and listings leave it null (`trade_offers_listing_option_chk`). Every write of a trade from a listing sets it, so its readers throw on a null one.
- `listing_option` names an option of the listing's terms when the trade was made, and an edit can reorder or remove options under a live or completed trade, so only a pending offer, which an edit turns stale, is judged against the listing's current options; anything else reads the trade's own items.
- Wants are inserted together and replaced together, so id order is the posted order.
- A range row's ranges are ordered by `position` and may overlap: an objekt fits the row once however many of them match it, so its match count is the union.
- At least one range per row is the input schemas' rule (`rangesSchema`), because a CHECK can't span the two tables.
- Matching an objekt to a want reads the indexer's current values, never the copies, because staff can edit a collection after a listing copies it.
- Wanting a specific serial is left to the listing's note.

## Needs

A listing can close once it has everything it asks for, all of any one of its options: each objekt want row then has `needed`, the objekts it takes across all of the listing's trades. Null takes them for as long as the pool lasts, and a payment row never has it.

- `needed` is a whole number of the row's `count` (`trade_listing_wants_needed_chk`), the same number of trades for every row of an option, since each trade brings them all.
- An "any of" row with `needed` takes each of its collections once, so it needs at most as many as it names.
- What a row was given is never stored, only counted from the trades whose items name it in `want_id` (`wantGiven()` and `choiceGiven()` in `packages/database/src/web/sql.ts`): completed trades are `received`, and those and the live ones together `taken`. So a cancelled or timed-out trade frees what it held, and neither the drain nor the timers write anything for it.
- An option is met once one of its rows needs less than one more trade gives (`wantMet()`, in SQL and in `lib/universal/trade-listings.ts`; change both together). The first option met closes the listing, so what it already has of another option is kept but no longer completed.
- An option can take as many more units as its row with the least left covers (`optionUnitsLeft()`). Once completed and live trades bring all of any option, the listing takes nothing for any of them (`listingUnitsLeft()`), an option of a payment alone included, and opens up again if a live one falls through.
- An edit replaces the want rows, which sets `want_id` null, so it then points the live trades' tokens at the new rows (`creditLiveTrades()`, `creditTokens()`). Completed trades stay unlinked, because the edit started from what was still needed.
- A live trade counts toward the edited rows only for the whole units it fills, everything one trade brings, because `wantMet()` closes the listing on one row. It goes to the option it fills most of, its own first, and its other tokens count toward nothing, so the poster may end up with extra.
- Only `$postListing` and `$editListing` write `needed`. A bundle and a buy listing never have it, because the pool or `max_units` closes them (`closingTrades()` in `listing.ts`).

## Units

A listing either offers a pool in units of `unit_size`, or is a buy listing that offers no objekts and pays for up to `max_units` units; `listingUnits()` parses the row into `{ kind: "pool", unitSize } | { kind: "buy", maxUnits }`, and `trade_offers_unit_size_chk` keeps exactly one of the two on a listing and both off a trade.

| Units  | One unit takes                   | A claim of N units                                           | Bounded by                                                              |
| ------ | -------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------- |
| `pool` | `unit_size` pool tokens          | picks `N * unit_size` pool tokens                            | the free pool                                                           |
| `buy`  | nothing: the poster pays instead | picks nothing, records `trade_offers.units = N` on its trade | `max_units` less the `units` of the listing's live and completed trades |

- One unit gives one option's want rows at their counts, so a claim of N units gives each row of its option at its count times N (`scaleWants()`), and its payment item holds the price times N.
- A listing posted without `unitSize` or `maxUnits` gets `unit_size` = the number of offered tokens: a bundle, everything for everything (`withListingRules()` in `listing.ts`).
- `trade_offers.units` is set only on trades from buy listings (`trade_offers_units_chk`); a pool listing's trade counts its units from its picks. `listingTakenUnits()` in `sql.ts` sums it for a buy listing (a pool listing reads 0 without the sum), and a pending offer holds none.
- Several claims on one listing can be live at once, each its own trade, as long as they pick different tokens.
- A listing has a ratio (`hasRatio()`) when its unit is smaller than everything it has ever offered, the pool and the tokens that left it, so one whose pool is down to a unit's worth keeps its ratio and a one-objekt listing never has one. Every other listing reads as a bundle.

## `updated_at` as a concurrency token

- Listing writes set it with `bumpUpdatedAt` (`packages/database/src/web/sql.ts`): the database clock, at least a millisecond past the old value. It strictly increases whatever the app servers' clocks say, and its millisecond precision survives a JS `Date` round trip.
- A claim sends the `updated_at` it saw, and the listing lock's `WHERE` includes it. A claim that waited behind an edit or a pool drop finds no row and is refused `listing_updated`.
- What moves a listing's `updated_at`, and what doesn't, is in [listings.md](listings.md).

## Timeline (`trade_messages`)

- Chat text and typed events share one stream per trade. Text bodies are ciphertext that only apps/chat reads ([apps/chat/README.md](../../apps/chat/README.md)).
- Events and notifications are written in the transaction that changes the trade ([lifecycle.md](lifecycle.md)).

## Payments

A payment is money the two parties move outside Apollo; the trade records what was agreed and whether its recipient says it arrived.

| Where                    | Holds                                                                                                                                                                                                                                                                   |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| listing's payment wants  | the claimer's: one per option that asks for a payment, each its own asking price for one unit, none when the listing only takes offers; the poster's: one in option 0 that prices every option, with no asking price when a buy listing only takes offers; the currency |
| `trade_offers` (listing) | `payment_side` (`to` the claimer pays, `from` the poster pays on top of their objekts or, on a buy listing, alone), `payment_methods`, `offers`                                                                                                                         |
| `trade_offers` (trade)   | `payment_methods`: on a trade with a payment, the listing's methods as the claim read them                                                                                                                                                                              |
| trade's payment item     | `amount` for every unit the trade took, at the asking price or the offer's amount, `currency`, `sender`; `marked_paid_at` once the sender marks it paid; `confirmed_at` and `method` once the recipient confirms it received                                            |

- A listing's items stay objekts. Its payment is its payment wants, sent by `payment_side`, with one currency, set of methods and offer mode whichever option is given; `trade_offers_payment_chk` keeps a listing's side, offer mode and at least one method together, and a trade has no side or mode (`trade_offers_trade_chk`).
- `offers` is the payment's offer mode: `price_only`, `price_or_offer` or `offer_only` ([listings.md](listings.md#offers-on-listings)). The poster's payment on top of their objekts is always `price_only`; the schema refuses another mode there (`withPaymentRules()`). `trade_listing_wants_shape_chk` lets a payment want's `amount` be null, which the app writes only with `offer_only`; `listingPayment()` throws on any other pairing.
- A claim or an offer writes the trade's payment item with `sender = payment_side` (`insertTrade()`). A poster's payment item keeps `listing_id`, so readers that find a trade's listing through its items still find it, a buy listing's trade included; a claimer's has none, like their tokens.
- A payment item is never live, so `goLive` and every other write that sets `live` touch objekt items only.
- Amounts are integer minor units in code, two decimals in every currency, KRW included (`packages/trades/src/payment.ts`). The input caps one unit at `MAX_PAYMENT_AMOUNT`, so the units a claim can take (`MAX_TOTAL_WANTED`) and a buy listing's most units (`MAX_BUY_UNITS`) keep every total inside `numeric(14,2)`.
- A listing's currency must have a rate on the newest `fx_rates` date (`assertSupportedCurrency()`), and every price shows in it, never converted.
- The claim copies the listing's methods onto the trade (`insertTrade()`), under the listing lock's `updated_at` guard, so an edit never changes what a live trade can be confirmed by or shows. `$confirmPayment` and the trade page read the trade's own.
- Only the recipient's Confirm received settles a payment. The payer's Mark paid is their word that they paid, which only the deadline counts ([lifecycle.md](lifecycle.md#payments)).
- When one side sends nothing but the payment (its part is `pay`, `tradeParts()`), its rater is the buyer and the other the seller; a payment beside objekts on both sides (`send_pay`) leaves two traders (`feedbackRole()`).
- A listing is a sale or a buy only when one side is payment-only, judged per option from each side's part (`listingParts()`): an option asking for the claimer's payment and no objekt rows is a sale, a buy listing (`max_units` set, never judged from how many objekts are left in a pool) a buy whichever option is given, anything else a trade. A listing is every type its options make it (`listingTypesOf()`), so "any Special objekt or $3" is both a trade and a sale, mirrored in SQL by the feed's Type filter.
- Direct offers and their counters carry no payment.
