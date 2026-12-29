# Listings and claims

A listing offers a pool of the poster's tokens in units, or, as a buy listing, a payment for up to its most units, and stays open while the trades claimed from it run beside it.

## Listing lifecycle

```
  $postListing
       |
       v
  +----------+   claims start trades beside it; the listing row itself doesn't change
  |   open   |   pool = its item rows with left_at null, live trades' tokens included
  +----------+
    |   |   |
    |   |   +-- poster withdraws, or deletes their account -----------> withdrawn
    |   |       (pending offers end; live trades carry on)
    |   +------ poster is banned ------------------------------------> removed
    |           (pending offers end; accepted trades are disputed)
    |
    +-- after any of its trades ends, or the drain drops a pool token:
        listingClosing(units, pool, live, completed, completedUnits, satisfied)
          a trade still live -------------------------------> stays open
          pool: satisfied, it has all of an option ---------> filled
                pool >= unit_size --------------------------> stays open
                else one of its trades completed -----------> filled
                else ---------------------------------------> broken
          buy:  completedUnits >= max_units ----------------> filled
                else ---------------------------------------> stays open
                                                  listing_closed -> poster
```

| Pool change                                                         | Effect                                                                                          |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| a trade completes                                                   | its picks get `left_at`; on a buy listing its `units` count toward `max_units`                  |
| a trade is cancelled or times out                                   | nothing; the picks it hadn't sent never left the pool, and a buy listing's units are free again |
| the drain sees a pool token leave the poster or turn untransferable | `left_at`, `updated_at` bumped                                                                  |
| the poster edits                                                    | rows still in the pool and all wants replaced, `updated_at` bumped, pending offers turn `stale` |

- A listing never reopens and never expires. A buy listing never breaks either, because it has no pool to lose.
- `listingClosing()` waits while a trade is live, because a pick on its way to the claimer has already left the poster, so the drain drops it from the pool before the trade completes.
- A trade is live by its status, read through the item that carries the listing's id (`listingPoolState` in `sql.ts`), because a buy listing's trade has no live poster item.
- `satisfied` holds once any option of a listing with [needs](data-model.md#needs) is met, however much of its pool is left and whatever its other options still need.
- Who runs the rule after a trade ends or a pool token drops is in [lifecycle.md](lifecycle.md#ending-a-trade).
- Every break sends `listing_closed` to the poster in the same transaction unless they are banned, naming the token when the drain dropped one. A fill notifies nobody.
- Nothing writes the listing statuses `claimed` and `timed_out`; `timed_out` marks older listings that closed when their one trade timed out.

## Posting, editing, withdrawing

`$postListing`, `$editListing` and `$withdrawListing` are in `lib/functions/trade-listings.ts`; post and edit share their checks (`checkTerms()`) and writes (`insertTerms()`).

- A post is made from one of the poster's linked accounts, pinned as `from_address`. An edit keeps that address, and the poster must still hold it.
- A token may sit in several open listings at once. Only a live trade reserves it.
- A token the poster can't offer comes back as a `token_unavailable` result naming it, not as a thrown error, so the composer can show the serial.
- One range that matches no collection refuses the whole post (`listing_range_empty`), so a dead range can't hide behind a live one in its row.
- An edit leaves `bumped_at` alone, so the listing keeps its place in the feed, and leaves live trades alone, because they hold their own copies.
- An edit may keep a token that is live in one of the listing's own trades. The composer's reads take the edited listing too, so they never flag what Save would keep.
- A listing with a live or completed trade stays a pool or a buy listing (`listing_kind_fixed`), because a completed buy trade would make a pool that runs dry read as filled.
- A buy listing's most units can't drop below the units its live and completed trades fill, or to its completed ones alone, which would leave it full with nothing live to close it (`listing_units_taken`).
- An edit turns the listing's pending offers `stale`. A withdrawal declines the claimers' offers and withdraws the poster's own counters. Who hears of either is in [offers.md](offers.md#who-hears-about-an-offer), and what happens to an offer that lands meanwhile in [docs/locking.md](../locking.md#rules).
- A ban or an account deletion closes the poster's listings, and an open listing blocks unlinking its address ([lifecycle.md](lifecycle.md#bans-unlinking-and-account-deletion)).
- An edit counts the live trades that still bring a whole trade toward its new [needs](data-model.md#needs).
- An edit asks for what was still needed when its form opened, and a completion leaves `updated_at` alone. So it sends the total received it started from (`receivedTotal()`) and is refused with `listing_updated` once that total changes, and the composer starts over.
- `updated_at` moves on an edit, a drain drop and every status change. Claims, offers, completions and bumps leave it alone, so a claim made on the listing as the claimer saw it still lands, held to what each want still needs under the lock.

## Bumping

`$bumpListing` sets an open listing's `bumped_at` to the database clock, which moves it to the top of the feed.

- A listing can be bumped once per `BUMP_COOLDOWN`, counted from the post or the last bump.
- A poster can bump `MAX_BUMPS` listings in any `BUMP_WINDOW`, so nobody fills the feed's first page with bumps. `readRecentBumps()` counts them from each listing's `bumped_at` and `created_at` rather than a counter, and its docblock says what that relies on.
- The update sets `updated_at` to itself, because leaving it out would let `$onUpdate` move it.

## The composer

`components/trade-listings/listing-composer.tsx` edits the posting input directly. Its rules are pure functions with their reasons in docblocks: `lib/universal/trade-listing-form.ts` holds the form and what holds Post back (`composerBlock()`), and `lib/client/listing-composer.ts` its wording.

- The UI speaks in ratios, never units. A new listing gives one objekt a trade, because a default that grows with the pool gives 20 objekts for one without the poster choosing to.
- A form with no unit size is a bundle, which takes the whole pool however the pool changes. Only "All" makes one: a number stepped or typed up to the pool's size stays that number as objekts are added.
- A stored listing doesn't say whether it was a bundle, so an edit opens at its number, and the poster presses "All" for the objekts they add to join the one trade.
- "Close once I have everything I'm looking for", or "from one option" with several, gives a listing [needs](data-model.md#needs). It starts ticked, because a poster who gets what they asked for otherwise keeps getting it until they withdraw.
- Ticked, a row's stepper says what the poster needs in all, and the ratio's other side steps how much of it each trade brings. The form holds each row's count per trade and, in `trades`, how many trades fill each option, so what the rows show is one times the other (`optionTotals()`).
- Stepping a row keeps each trade at what the poster last chose, so needing a second copy keeps 1 : 1. A total that doesn't divide by that takes the closest amount under it until it does again (`splitTotals()`).
- Unticked, `trades` is left out and a row's stepper says what each trade asks for.
- When one trade takes the whole pool, the listing closes with that trade, so the box is hidden and the rows ask for one trade's worth, copies included (`closingTrades()`). The pool growing brings the box back.
- With several options each box steps its own side of the ratio, because they trade at different ones.
- An edit of a listing with needs starts from what is still needed (`stillToGet()`), what live trades bring included, and warns when the new terms leave one of those trades out (`leavesTradeOut()`).
- The form's `options` array is the input's shape, so an option's index is its stored `option`.
- The poster's payment with no objekts offered is a buy listing; with objekts it is paid on top of them, at a fixed price.
- An edit's unit size isn't held to the pool, because tokens sent in a live trade leave the pool while that trade keeps the listing open.
- Compare ranges as Post sends them: one naming an artist's whole roster goes as that artist (`collapseWholeGroup()`).
- A composer can start from a `ListingDraft`, as the grid page's does (`gridListingTerms()`). Post checks a draft like anything typed.
- Only the `/market` layout preloads `dismissedNoticesQuery`, so a composer opened on another page awaits that query before mounting. Mounting it cold suspends the page around it.
- A Post or Save that gives a listing its first range row opens the [range offers notice](feedback.md#notices) first, unless it was dismissed. Ticking "Open to offers" doesn't.

## The feed

`$fetchListingFeed` (`lib/functions/listing-feed.ts`, its filters in `lib/server/trades/feed.server.ts`) shows every open listing the filters match, latest `bumped_at` first, however much of its pool live trades hold. My trades' Listings tab (`$fetchMyListings`) pages the viewer's own the same way.

- The cursor carries the last row's `(bumped_at, id)` as its page read them rather than its id alone, because a bump between pages would move a looked-up cursor row to the top and repeat the feed.
- A pool lives only in the web database: a token the poster has moved stays in it until the drain drops it, and a locked token stays in it, blocked, because a lock never reaches the drain.
- The Type filter is `listingTypesOf()` written again as SQL (`typeConditions()`): change the two together.
- A buy listing never matches the Offering filters, because it offers no objekt. With only the navbar's artists narrowing, it matches when one of its want rows names one of them.
- A "Looking for" filter needs one range or one collection of one want row to hold every narrowed value, so the member of one and the season of another don't add up.
- A range with no artist is judged by its members' artists (`rangeOfArtists()`), so a range of HeeJin never matches idntt.
- The trade tables don't hold which version an offered copy is, so the Offering version filter first asks the indexer about every copy the open pools offer (`withOfferedVersion()`). A copy that hasn't been judged yet matches neither version.
- The header counts every open listing, and only while nothing narrows the feed, because a count of the matches would repeat all the work of filtering, the version lookup included.
- A version under "Looking for" matches only the wants held to that version, because nearly every want takes either.
- A listing with needs shows what it still needs (`stillWanted()`, `wantedCount()`), and its received collections are gone from the "Looking for" filter too. What a live trade holds still shows, because it may fall through.
- Beside a payment, a row shows what one trade brings instead, because the price is for one trade.
- What a slip shows is decided in `lib/universal/listing-slip.ts` and drawn by `components/trade-listings/slip.tsx`, whose parts the feed, My trades and the My trades skeleton share.

## The listing page

`$fetchTradeListing` answers the page from one read of the listing row: the public `listing` (`readPublicListing()` in `detail.server.ts`) and the session's `viewer`. The verdicts both carry are pure, in `lib/universal/trade-listings.ts`.

| `viewer` role        | Who                                                   | Carries                                                                                                     |
| -------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `anonymous`          | signed out                                            | nothing                                                                                                     |
| `closed`             | anyone signed in, on a closed listing                 | the latest trade from it the viewer was a party to                                                          |
| `poster`             | the poster, on an open listing                        | the pending offers, every trade the listing started and when a bump comes back (`bumpLimitEnd`)             |
| `claimer`, `offerer` | a viewer with a live trade or a pending offer from it | that trade or offer; a claimer holds at most one                                                            |
| `unlinked`           | anyone else without a COSMO link                      | nothing                                                                                                     |
| `candidate`          | anyone else                                           | the account it read (`address`), and for each option the most units they can take and what they hold for it |

- `listing` is public, so it never says who holds a claim, only that an objekt is in a trade. Once the listing is filled it names the COSMO account behind the latest completed trade.
- Every listing-page query sits under `tradeListingKey`, which `removeViewerQueries()` clears on an account change. The route sets `preload: false`, because a candidate's answer reads their holdings.
- A candidate's holdings are read at the account the query names. One they no longer hold, as from a stale tab, falls back to their primary.
- `stop` says what stops every claim right now (`listingStop()`): `blocked` is a fault on the poster's side, and `busy` means live trades hold the rest, or bring all of one of the options the poster needs.
- Once the poster has all of an option, a `busy` listing never opens up again, so its note says it closes with its last live trade (`busyHold()`).
- The poster's Offers tab, the offerer's panel and `$acceptOffer` share one verdict (`offerRefusal()`), so the page shows what accepting would answer.
- `fitsWant()` decides which objekts fit a want row, for the picker, claims, offers and counters alike. The picker's query (`rangeFilterObjektsQuery`) and the holdings reads (`readCandidates()`) repeat it as SQL.
- `poolStanding()` tells the poster where each objekt is. For one that left the pool it reads the newest trade that held it live when it left, so an objekt traded once, offered again and then moved out reads as gone.
- The share card (`lib/server/listing-card.server.tsx`) draws an open listing's pool for what it still needs, but shows neither the note nor how the listing stands, because chat apps keep the image long after the listing changes.

## Claims

`$claimListing` runs `preflightClaim()` without locks, then `lockAndRecheck()` and `insertClaim()` in one transaction (`lib/server/trades/claim.server.ts`). Whether the request claims at once or sends an offer is `claimTerms()` ([below](#offers-on-listings)).

- The claimer claims as one of their linked accounts, the input's `address`, which gives their tokens and becomes the trade's `to_address`.
- A claim becomes an `accepted` trade with `deadline_at = now() + CLAIM_WINDOW` (48 h), all its objekt items live, an `accepted` event and `listing_claimed` to the poster. The trade records the option it gives in `listing_option`.
- A buy listing's claim picks nothing and records the units it fills in `units`. The seller sends their objekts on chain, the poster pays outside Apollo, and the seller marks the payment received.
- Claims on one listing serialise on its row lock, while the trades they create run side by side.
- A claimer holds at most one live trade or pending offer per listing (`listing_claim_exists`).
- `listing_own` also refuses a listing posted from an address the claimer holds now under another user id, as a relinked one is.
- Refusals are checked in a fixed order, so the same request always gets the same answer: the listing and its poster, then the request's terms and pool picks, then the claimer's tokens. Everything that could have changed is checked again under the lock.
- `listing_full` also refuses a claim that brings more than its option still needs, or a collection an "any of" row was given since, and any claim once trades bring all of another option (`readNeeds()`).
- `listing_closed` and `listing_updated` win over a refused pick: preflight re-reads the listing before blaming the poster or a pick (`refuseAfterRecheck()`).
- A token that goes live elsewhere between the recheck and the insert hits the live-token index, which `refuseLiveClash()` turns into the refusal naming its side.

## Offers on listings

Acceptance is decided per option. An option takes offers when it has a range row, because a range matches many serials and only the poster knows which they meant, or when its payment's offer mode lets the claimer name the amount. `claimTerms()` decides each request from the option and the amount per unit it carries, if any:

| Option                                      | No amount                                                       | An amount                                                        |
| ------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------- |
| no payment, or a fixed price (`price_only`) | a claim, or an offer with a range row                           | refused                                                          |
| open to offers (`price_or_offer`)           | a claim at the asking price, or an offer at it with a range row | an offer at that amount; the asking price itself is as no amount |
| offer only (`offer_only`)                   | refused                                                         | an offer at that amount                                          |

- An option without the payment ignores the mode, so "any Special objekt or $3 fixed" claims the $3 at once and sends the Special pick as an offer.
- An offer is the same `$claimListing` request through the same checks and locks. It creates a `pending` trade with `proposed_by = to`, `expires_at = now() + OFFER_WINDOW` (72 h), nothing live, an `offered` event and `offer_received` to the poster.
- Its payment item holds the offered amount times its units, so accepting it starts the trade at that amount.
- Whoever sends an offer or a counter names its amount, whichever side pays it. On a buy listing it is what the poster pays per unit.
- Nothing is reserved, so several offers on one listing may pick the same tokens.

### Countering

`$counterListingOffer` answers a pending offer with new terms, from whichever party it waits on.

- The counter keeps the offer's listing, option and both pinned addresses, with the poster on `from` and the claimer on `to` whoever sends it ([data-model.md](data-model.md#sides)).
- It is judged as a fresh offer on the listing as it is now, through the claim's own checks (`preflightClaim()`, `recheckClaim()`), which pass over the offer it answers when they look for the claimer's other trade. It refuses in the words accepting would use for the sender (`failedCheckError()`).
- It is always written `pending` with its own `OFFER_WINDOW`, even when the same terms sent as a first request would claim at once. The offer ends `countered` in the same transaction.
- `counter_unchanged` refuses a counter with the offer's own terms. It runs after the rechecks, so an identical counter on an objekt that became unavailable gets that objekt's refusal.
- Its sheet opens at the offer's units, and Send waits while they are more than the listing has left (`counterHelp()`).
- The counter sheet reads the claimer's holdings at `to_address` whoever opens it (`readCounterContext()`). It marks an objekt that can't be traded without a reason, and names only ones that fit the option's rows or sit in the offer, so the poster learns nothing of the claimer's other locks.

### Accepting

`$acceptOffer` judges an offer on a listing against the listing as it is now, at the option its `listing_option` names.

- It reads the indexer and the listing's terms before the transaction. The terms can't go stale, because an edit would have turned the offer `stale` under its lock. Then `recheckListingOffer()` repeats every check under the locks of the users, the offer and the listing.
- Either party may be the accepter, and the order of the checks is the same for both. `offerRefusalOf` words each refusal for its reader: the accepter's own token comes with its reason, the other party's without ([offers.md](offers.md#what-a-refusal-may-reveal)).
- Accepting allocates the tokens to the rows afresh (`fillsExactly()`), because a trade accepted meanwhile may have given an "any of" row the collection one was sent for. On a listing with needs they then name the rows they fill now.
- A pending offer holds nothing, so a buy listing can fill up under it, or a listing get what it needs elsewhere (`listing_full`).
- The accepter's own objekts go live first, so a live-token clash names the right side.
- It then becomes `accepted` with the claim window, and the proposer hears `offer_accepted`.
