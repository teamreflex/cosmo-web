# Lock order

Every web-database transaction that locks more than one kind of row takes them in the order below, because two transactions locking the same rows in opposite orders deadlock and Postgres aborts one with `40P01`.

## The order

```
  0  list_drain_cursor    schedules only: drain-outbox FOR UPDATE, trade-timers FOR SHARE
         |                (web reads it without a lock)
         v
  1  user rows            one statement, ORDER BY id, strength per writer (table below)
         |                web: lockParties()   schedules: lockUsers()
         v
  2  cosmo_account        written by linking, unlinking, the primary switch and account
         |                deletion after they lock the user, deletion locking the links in
         |                id order; cacheAccounts() upserts usernames with no user lock;
         |                trade writes read links (readLockedLinks())
         v
  3  address rows         objekt_list_entries, then pins and locked_objekts, then
         |                binder_entries, then binder covers: unlinking and account deletion;
         |                drain-outbox deletes all but locked_objekts in this order right after the cursor
         v
  4  trade rows           live trades, then pending offers, ORDER BY id
         |
         v
  5  listing rows         ORDER BY id, in a statement of their own
         |
         v
  6  trade_feedback  ->  user_feedback_stats   (one upsert, addFeedbackStats())
```

A writer skips the steps it doesn't touch. A claim, for example, locks users, then the listing, and inserts its trade.

## Why users come first

- Account deletion locks the user `FOR UPDATE`, then writes their `cosmo_account` rows, offers and listings.
- Every insert that names a user through a foreign key, a notification above all, takes `FOR KEY SHARE` on that user.
- A writer that locked a trade or listing before its users would wait on a deletion that is waiting on it.
- So a writer's first statement locks every user it may check or notify. A user whose row is gone by then is refused, or skipped as a recipient.

## User lock strength

| Strength            | Blocks                            | Taken by                                                                                                                                              | Why                                                                                                                                                   |
| ------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FOR UPDATE`        | every other strength              | account deletion, deletion-link request                                                                                                               | nothing may touch the user until the row is gone or the token replaced                                                                                |
| `FOR NO KEY UPDATE` | itself, `FOR SHARE`, `FOR UPDATE` | ban, market ban, set role, profile picture change, COSMO link, unlink, primary switch, claim, offer on a listing, direct offer, counter, accept, bump | serialises one user's parallel claims (one trade per listing, a token in one live trade), link changes (the cap, one primary) and bumps (`MAX_BUMPS`) |
| `FOR SHARE`         | `FOR NO KEY UPDATE`, `FOR UPDATE` | listing post, edit and withdraw, party actions on an existing trade (marking a payment paid or received included), staff trade actions                | keeps a ban, deletion or link change from landing halfway, without serialising these writes against each other                                        |
| `FOR KEY SHARE`     | `FOR UPDATE`                      | drain-outbox, trade-timers, chat Send                                                                                                                 | only needs the row to outlive the notifications' foreign keys, so it never waits on a party's own action                                              |

## Rules

- Lock each kind of row with one `SELECT ... ORDER BY id FOR ...` before its guarded update, because a multi-row `UPDATE` locks rows in scan order.
- Lock trade rows and listing rows in separate statements, trades first. Both kinds live in `trade_offers`, so one statement would lock them in id order across kinds.
- Read COSMO links after the user lock, in a statement of their own (`readLockedLinks()`). A lock that waited on a link change re-reads only the locked row, so links joined into the locking statement would be the ones from before the wait.
- Unlinking finds its counterparties by reading the address's pending offers before the lock, then locks them with the user in one statement. An offer from a user it didn't lock that appears meanwhile refuses `cosmo_unlink_offer_arrived`, where [the ban](#the-bans-two-batches) locks such users in a second batch.
- drain-outbox deletes address rows before it locks users. Unlinking can't deadlock with it, because it deletes them in the same table order and its user lock never blocks the drain's `FOR KEY SHARE`.
- Account deletion's `FOR UPDATE` does block that lock, so a deletion racing a batch that clears the user's rows and touches their listings or offers can deadlock. The drain retries, and a rolled-back deletion keeps its email token.
- Binder edits lock the binder before its entries (`lockOwnedBinder()`), the reverse of step 3, so an edit can deadlock with the drain clearing the same entry.
- Read a buy listing's taken units after the listing lock, in a statement of its own (`readTakenUnits()` in `claim.server.ts`), for the same reason: claims and accepts on one listing serialise on that lock and none moves its `updated_at`, so a sum in the locking statement would miss the trade the one before it committed and let both pass `max_units`.
- A write that ends a listing's pending offers locks them before the listing. Edit and withdraw read the offers first (`listingOffers()`), lock their claimers with the poster, then the offers (`lockListingOffers()`), then the listing.
- An edit re-reads the offers under the listing's lock and refuses with `listing_updated` if one appeared. A withdrawal leaves that offer to trade-timers ([docs/trades/listings.md](trades/listings.md#posting-editing-withdrawing)).
- A write that closes a listing without holding its offers (`closeSpentListings`, after a trade ends or the drain drops a pool token) never ends them. trade-timers ends them later ([docs/trades/lifecycle.md](trades/lifecycle.md#timers-decisions)), locking users then offers and never the listing, because a listing never reopens.
- Every writer of a trade's timeline (`trade_messages`) holds that trade's row first, by locking it `FOR NO KEY UPDATE` or by having inserted it. Message ids then commit in order, so a chat stream reading past its last id never skips one ([apps/chat/README.md](../apps/chat/README.md)).
- trade-timers' deadline pass locks the cursor `FOR SHARE`, so it waits for a drain batch in flight and judges deadlines against a watermark whose transfers are all recorded ([apps/schedules/CLAUDE.md](../apps/schedules/CLAUDE.md)).

## The ban's two batches

`lockForBan()` (`apps/web/src/lib/server/staff-users.server.ts`), which the full and the market ban share, can't know every user to lock before it holds the banned user's row.

1. Read the pending offers sent to the user and, for a full ban, their accepted trades, without a lock.
2. Lock the user and every counterparty found, `FOR NO KEY UPDATE`, in one statement.
3. Read them again. Counterparties of a trade or offer that committed while the ban waited are locked in a second statement.
4. Both bans lock the user's accepted trades in id order, a full ban one at a time as it disputes each. Then `closeOpenOffers()` locks the pending offers, then the open listings.

- Step 3 is the one place users are locked outside id order. Its users can only come from writes that committed while step 2 waited, because once the ban holds the user's row, no new write with that user can commit.
- One of those users may start another write with the banned user before step 3 locks them. That write holds their row and waits on the banned user while step 3 waits on them, so Postgres aborts one of the two with `40P01`.
- A market ban changes no accepted trade, but still locks them because drain-outbox and trade-timers lock the listings of the trades they end in the trades' order, not the listings'. Holding the trades makes the task and the ban wait on each other there, before either locks a listing.

## Who follows it

Web paths are under `apps/web/src/lib/`.

| Writer                         | Code                                                                                         | Users                                                     | Then                                                                                              |
| ------------------------------ | -------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Account deletion               | `deleteAccount()`, `server/account-deletion.server.ts`                                       | `FOR UPDATE`                                              | its links in id order, address rows, pending offers, open listings (`closeOpenOffers()`)          |
| Deletion-link request          | `createDeletionToken()`, same file                                                           | `FOR UPDATE`                                              | its `verification` rows                                                                           |
| COSMO link                     | `linkVerifiedAccount()`, `server/cosmo-accounts.server.ts`                                   | `FOR NO KEY UPDATE`, the caller                           | `cosmo_account`, then the address's pins and locked objekts                                       |
| Unlink                         | `unlinkCosmo()`, same file                                                                   | `FOR NO KEY UPDATE`, the caller and their offers' parties | `cosmo_account`, address rows, then the address's pending offers (`closeOpenOffers()`)            |
| COSMO profile cache            | `cacheAccounts()`, same file                                                                 | none                                                      | `cosmo_account` upsert of the new and renamed accounts                                            |
| Primary switch                 | `setPrimaryCosmo()`, same file                                                               | `FOR NO KEY UPDATE`, the caller                           | `cosmo_account`, the old primary then the new                                                     |
| Ban                            | `banAndSweep()`, `server/staff-users.server.ts`                                              | `FOR NO KEY UPDATE`, two batches                          | accepted trades, pending offers, open listings                                                    |
| Market ban                     | `banFromMarket()`, `server/market-ban.server.ts`                                             | `FOR NO KEY UPDATE`, two batches                          | accepted trades, pending offers, open listings                                                    |
| Lift a market ban              | `liftMarketBan()`, same file                                                                 | the user's own update                                     | nothing                                                                                           |
| Set role                       | `$setRole`, `functions/staff-users.ts`                                                       | `FOR NO KEY UPDATE`                                       | nothing                                                                                           |
| Post a listing                 | `$postListing`, `functions/trade-listings.ts`                                                | `FOR SHARE` (`lockLinkedPoster()`)                        | nothing                                                                                           |
| Edit a listing                 | `$editListing`, same file                                                                    | `FOR SHARE`, poster and claimers                          | pending offers, then the listing `FOR UPDATE`                                                     |
| Withdraw a listing             | `$withdrawListing`, same file                                                                | `FOR SHARE`, poster and claimers                          | pending offers, then the listing                                                                  |
| Bump a listing                 | `$bumpListing`, same file                                                                    | `FOR NO KEY UPDATE`, the poster                           | the listing                                                                                       |
| Claim, or offer on a listing   | `lockAndRecheck()`, `server/trades/claim.server.ts`                                          | `FOR NO KEY UPDATE`, both                                 | links, then the listing `FOR NO KEY UPDATE`                                                       |
| Direct offer                   | `$sendOffer`, `functions/trade-offers.ts`                                                    | `FOR NO KEY UPDATE`, both                                 | links                                                                                             |
| Counter to a direct offer      | `$counterOffer`, same file                                                                   | `FOR NO KEY UPDATE`, both                                 | the offer, then links                                                                             |
| Counter on a listing           | `$counterListingOffer`, `functions/trade-listings.ts`                                        | `FOR NO KEY UPDATE`, both (`lockPartyTrade()`)            | the offer, then links, then the listing `FOR NO KEY UPDATE` (`recheckClaim()`)                    |
| Accept                         | `$acceptOffer`, `functions/trade-offers.ts`                                                  | `FOR NO KEY UPDATE`, both                                 | the offer; for an offer on a listing, the listing (`recheckListingOffer()`), then links           |
| Decline, withdraw, cancel      | `$endOffer`, same file; `$cancelTrade`, `functions/trades.ts`                                | `FOR SHARE`, both (`lockPartyTrade()`)                    | the trade, then its listings (`endTrade()`)                                                       |
| Ask to cancel and its answers  | `$requestCancel`, `$withdrawCancel`, `$declineCancel`, `$agreeCancel`, `functions/trades.ts` | `FOR SHARE`, both (`lockPartyTrade()`)                    | the trade; an agree, its listings (`endTrade()`), then its reports                                |
| Dispute                        | `$openDispute`, `functions/trades.ts`                                                        | `FOR SHARE`, both (`lockPartyTrade()`)                    | the trade                                                                                         |
| Mark a payment paid            | `$markPaid`, `functions/trades.ts`                                                           | `FOR SHARE`, both (`lockPartyTrade()`)                    | the trade                                                                                         |
| Confirm a payment              | `$confirmPayment`, `functions/trades.ts`                                                     | `FOR SHARE`, both (`lockPartyTrade()`)                    | the trade; when it completes, its listings (`endTrade()`)                                         |
| Accept a different copy        | `$acceptSubstitute`, `functions/trades.ts`                                                   | `FOR SHARE`, both (`lockPartyTrade()`)                    | the trade; when it completes, its listings (`endTrade()`)                                         |
| Staff reminder                 | `remindTradeParty()`, `server/staff-trades.server.ts`                                        | `FOR SHARE`, both                                         | the trade                                                                                         |
| Leave feedback                 | `$leaveFeedback`, `functions/feedback.ts`                                                    | `FOR SHARE`, both                                         | the trade, `trade_feedback`, stats                                                                |
| Remove feedback (staff)        | `$removeFeedback`, same file                                                                 | none                                                      | the trade, `trade_feedback`, stats                                                                |
| Staff complete, cancel, extend | `actOnTrade()`, `server/staff-trades.server.ts`                                              | `FOR SHARE`, both                                         | the trade, then its listings                                                                      |
| drain-outbox                   | `applyPlan()`, then `applyTrades()`, `apps/schedules/src/functions/drain-outbox.ts`          | `FOR KEY SHARE`, everyone it may notify, after the cursor | live trades, pending offers, their listings (`breakOffers`), then each completed trade's listings |
| trade-timers, offer passes     | `apps/schedules/src/functions/trade-timers.ts`                                               | `FOR KEY SHARE`, both                                     | the offers, never a listing                                                                       |
| trade-timers, deadline pass    | same file                                                                                    | `FOR KEY SHARE`, both, after the cursor                   | live trades, then their listings                                                                  |
| chat Send                      | `insertMessage`, `apps/chat/src/store.ts`                                                    | `FOR KEY SHARE`, sender and recipients                    | the trade                                                                                         |
| chat Remove                    | `removeMessage`, same file                                                                   | none                                                      | the trade                                                                                         |

A new writer that locks more than one kind of row picks its user strength from the table above, follows the rules, and gets a row here.
