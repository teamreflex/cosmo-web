# Trade lifecycle

`transition()` in `packages/trades/src/lifecycle.ts` is the state machine for every trade; writers that end trades or offers in guarded SQL take their statuses from `offerTransition()` and `listingTransition()`.

## Statuses

| Status                                                   | Reached by                                                                                                                                     |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `pending`                                                | a direct offer, a counter, an offer on a listing ([offers.md](offers.md))                                                                      |
| `accepted`                                               | a claim, an accepted offer, a staff extend                                                                                                     |
| `completed`                                              | every item done: a token's arrival (drain), an accepted copy or a payment's confirmation, a staff complete, a staff extend                     |
| `cancelled`                                              | a party while nobody has acted: nothing sent, no payment marked paid or confirmed (`cancelled_by` names them), both parties (`both`), or staff |
| `timed_out`                                              | the deadline passed the watermark with nothing done: no token arrived, no payment confirmed or marked paid                                     |
| `disputed`                                               | a party's dispute, a ban (`party_banned`), the deadline with something done or marked paid and something owed (`deadline_passed`)              |
| `declined`, `withdrawn`, `countered`, `expired`, `stale` | the ways a pending offer ends                                                                                                                  |

- Live means `accepted` or `disputed` (`liveTradeStatuses`). Open means pending or live (`openTradeStatuses`).
- A disputed trade's deadline stops. Transfers are still recorded, but nothing completes it on its own.

## Ways out of a live trade

| From                     | Event                                           | Who                                     | To                                                 |
| ------------------------ | ----------------------------------------------- | --------------------------------------- | -------------------------------------------------- |
| `accepted`               | every item sent                                 | drain                                   | `completed`                                        |
| `accepted`               | the last item done is a payment confirmation    | the payment's recipient                 | `completed`                                        |
| `accepted`               | the last item done is an accepted copy          | the objekt's receiver                   | `completed`                                        |
| `accepted`               | `cancel`, nothing sent, arrived or marked paid  | a party not owed an unconfirmed payment | `cancelled`                                        |
| `accepted` or `disputed` | `agree_cancel` to the other party's request     | the party who didn't ask                | `cancelled` (`both`)                               |
| `accepted`               | `dispute`, before the deadline                  | a party, or a ban                       | `disputed`                                         |
| `accepted`               | `time_out`, deadline at or before the watermark | `trade-timers`                          | `timed_out` or `disputed`                          |
| `accepted` or `disputed` | `staff_cancel`                                  | staff with `trade: ["cancel"]`          | `cancelled`                                        |
| `disputed`               | `staff_complete`                                | staff with `trade: ["resolve-dispute"]` | `completed`                                        |
| `disputed`               | `staff_extend`                                  | staff with `trade: ["resolve-dispute"]` | `accepted`, or `completed` when everything arrived |

## Party actions

`$cancelTrade` and `$openDispute` (`lib/functions/trades.ts`) go through `partyAction()`, which refuses in this order:

1. `trade_status_changed` when the trade is no longer accepted.
2. `trade_deadline_passed` once `deadline_at <= watermark`, since `trade-timers` owns the trade from then.
3. A cancel: `trade_cancel_payment_due` from the recipient of an unconfirmed payment, because Apollo can't see whether the money already reached them; they dispute instead, or let the deadline pass.
4. A cancel: `trade_cancel_started`, or `trade_cancel_started_payment` on a trade with a payment, once anything is sent or a payment marked paid or confirmed (`isDelivered()`). A token the indexer shows at its receiver counts before the drain has recorded it.

- A dispute files a `trade` report, sets `dispute_report_id`, freezes the trade and notifies the other party.
- A cancel notifies the other party and changes nothing on the listing's pool, since the picks never left it.

## Asking to cancel

Where a party can't cancel alone, Cancel asks the other party to agree (`askToCancel()`); `cancelMode()` says which a party's Cancel does. `cancel_requested_by` holds the side waiting on an answer.

| Event             | Server function   | Who                                                                                              | Writes                                                                                                       |
| ----------------- | ----------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `request_cancel`  | `$requestCancel`  | a party where `cancel` is refused for `payment_due` or `already_started`, or on a disputed trade | `cancel_requested_by`, a `cancel_requested` event, `trade_cancel_requested` to the other party               |
| `withdraw_cancel` | `$withdrawCancel` | the side that asked                                                                              | clears it, a `cancel_request_withdrawn` event                                                                |
| `decline_cancel`  | `$declineCancel`  | the other side                                                                                   | clears it, a `cancel_request_declined` event                                                                 |
| `agree_cancel`    | `$agreeCancel`    | the other side                                                                                   | `endTrade()` to `cancelled` by `both`, a `cancel_agreed` event, `trade_cancel_agreed` to the side that asked |

- One request waits at a time (`cancel_requested`), and only a live trade holds one, since [ending a trade](#ending-a-trade) nulls the column.
- Anything sent or paid clears a request made before it, so nobody agrees to a cancel asked of a different trade. Every writer of an item event or a staff extend stores the cleared state with a `cancel_request_cleared` event where `cancelRequestCleared()` says so.
- A party's dispute and the deadline keep a request; a ban's dispute clears it, leaving the trade to staff.
- Asking and agreeing are refused `trade_transfer_pending` while a token is at its receiver before the drain recorded it, because the drain is about to clear the request. Like a cancel's, that check reads the indexer before the lock, so it's best effort.
- Agreeing on a disputed trade resolves its open reports (`resolveReportsAsParties()`), as [moderation.md](../moderation.md) describes.
- Apollo can't see anything sent back after a mutual cancel, so the dialogs leave any return to the parties. A returned pool objekt doesn't rejoin its listing.

## Accepting a different copy

`$acceptSubstitute` (`lib/functions/trades.ts`) is an objekt's receiver accepting another copy of its collection in place of the pinned token; `$fetchSubstituteCandidates` lists the copies they can pick. Both read through `lib/server/trades/substitute.server.ts`.

- A copy is a transfer to the receiver's pinned address from any account, since people trade from several, stamped between `accepted_at` (less a minute of clock slack) and the drain's watermark. The watermark means the drain has already recorded any pinned arrival that transfer was, and it keeps out hot blocks.
- A transfer already recorded on any item can't be accepted again. The partial unique index serialises two accepts of one transfer, which `FOR SHARE` party locks alone don't.
- It writes the copy onto the item ([data-model.md](data-model.md#items-trade_offer_items)) and settles it as a drained arrival would, completing an accepted trade whose last item it was. A disputed trade records it and stays with staff.
- Nothing detects a different copy on its own: a receiver who never accepts one can still cancel, and the deadline judges the pinned tokens only.

## Payments

`$markPaid` is the payment's sender saying they paid, and `$confirmPayment` its recipient saying it arrived and by which of the trade's `payment_methods`.

- Only the recipient's confirmation settles a payment: `isDone()` and completion ignore the paid mark.
- The paid mark counts wherever the payer could be out of pocket (`isDelivered()`): it stops a cancel, and a payment marked paid and not confirmed disputes the trade at its deadline instead of timing it out.
- Until it is confirmed a payment is owed, so its recipient can't cancel alone, only ask the payer to agree.
- Both go through `partyAction()` like a cancel, but a disputed trade takes them too, because its clock is stopped. It stays disputed for staff.
- A confirmation that settles an accepted trade ends it here, as the drain does for a last token. Otherwise neither notifies anyone.

## Ending a trade

`endTrade()` exists in both apps (`lib/server/trades/trade.server.ts` and `apps/schedules/src/trades.ts`), because they run on different database drivers, and does the same steps:

1. Sets the status, `cancelled_by` and `ended_at`, and nulls `cancel_requested_by`, guarded on the status it locked.
2. Clears `live` on its items.
3. Locks its open listings in id order.
4. If it completed, marks its picks `left_at` in each listing's pool; a buy listing's trade has none.
5. Closes each listing that can no longer make a unit, or a buy listing whose completed units reached its most, with `closeSpentListings` ([listings.md](listings.md#listing-lifecycle)). The web app's `endTrade()` runs it itself; the schedules one returns the listings, and the drain or `trade-timers` closes them once every trade in the batch has ended, since one live trade keeps a listing open.

| Part of a step            | Shared by both apps in                                                                                             |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| which rows it matches     | `lockedTradeRow()`, `openListings()`, `poolRows()` and `listingClosingColumns` in `@apollo/database/web/sql`       |
| what it decides           | `endedTradeColumns()`, `substitutePools()`, `leavingPicks()` and `closingListings()` in `@apollo/trades/lifecycle` |
| the steps and their order | nothing: change both `endTrade()`s and both `closeSpentListings`                                                   |

- A writer that changes an item and then ends the trade passes `endTrade()` the changed items, because `leavingPicks()` reads an accepted copy from them.
- The schedules `endTrade()` takes only `completed` and `timed_out`; a new ending there needs a case in `tradeEnding()`.

## Events, notifications and live updates

- Every change writes its `trade_messages` event and its notifications in the same transaction as the status change, so neither can disagree with the trade.
- Notifications skip recipients with an active ban, and every recipient's user row is locked in that transaction, because the notification's foreign key takes `FOR KEY SHARE` on it ([docs/locking.md](../locking.md)).
- After the commit, the writer publishes the trade's id on Redis `trade-events` (`publishTradeUpdates()`), and apps/chat re-reads the trade for open trade pages. Publishing before the commit would show stale state.
- In apps/schedules, notifications go in through `insertTradeNotifications` inside the transaction, because the web client there has one connection ([apps/schedules/CLAUDE.md](../../apps/schedules/CLAUDE.md)).
- No writer sends email. `send-notification-emails` reads the committed rows a minute later ([notification-emails.md](notification-emails.md)).

## Timers' decisions

`trade-timers` runs every minute; its locking and batching are in [apps/schedules/CLAUDE.md](../../apps/schedules/CLAUDE.md#trade-timers).

- A deadline is judged against the drain's watermark, `list_drain_cursor.chain_time`, never `now()` (`isTimedOut()`). A transfer stamped before the deadline but drained late still counts, because the watermark only reaches the deadline once that transfer is drained.
- With no watermark yet, nothing times out.
- A trade where nothing was done times out, and its picks stay in the listing's pool. One where something was done or marked paid and something is still owed is disputed, because a side may be out of pocket.
- A pending offer expires on `now()` instead ([offers.md](offers.md#windows)).
- A fill or break closes a listing without locking its offers, so a later pass ends them, and `$acceptOffer` refuses such an offer `listing_closed` until then. The claimer's are declined with `offer_declined`, the poster's own counters withdrawn unannounced.

## Disputes and staff actions

Staff act through `lib/functions/staff-trades.ts`: a cancel, complete or extend runs in `actOnTrade()` and a reminder in `remindTradeParty()`, both in `lib/server/staff-trades.server.ts`.

- Staff can't act on their own trades (`trade_own`).
- Each action names the dispute report it was taken from (none for an undisputed trade), and is refused `trade_status_changed` if `dispute_report_id` has changed since.
- Each action writes a staff audit row in its transaction, and a cancel, complete or extend also resolves the trade's open reports there. How trade reports relate to other reports is in [docs/moderation.md](../moderation.md).
- `$staffCancelTrade` cancels any accepted or disputed trade. The trade page's dialog requires a note, but the server also accepts a cancel without one.
- `$staffCompleteTrade` completes a disputed trade whatever its items have done.
- `$staffExtendTradeDeadline` gives a disputed trade the time it had left when it was last frozen, plus `EXTEND_HOURS`. It returns to `accepted` with `dispute_report_id` and any request to cancel cleared, or completes when everything has arrived.
- An extend that doesn't complete the trade is refused `trade_party_banned` while a party is banned, because they couldn't sign in to finish it.
- `$staffRemindTradeParty` (`remindTradeParty()`) tells one party of an accepted or disputed trade that it is waiting on them: a `party_reminded` event both parties read, and a `trade_reminder` notification to that party, which is [mailed whatever their settings](notification-emails.md#staff-reminders). The trade and its reports stay as they are.
- A reminder is refused for a party whose account is gone or banned (`trade_reminder_unreachable`), and within `REMINDER_GAP_HOURS` of the last one to that party (`trade_reminder_recent`).
- Banning the poster, from the app or the market, is the only way staff remove a listing.

## Bans, unlinking and account deletion

Either ban and an account deletion act on every address the user links; unlinking acts on one address and only on what is pinned to it on the user's side (`addressParty()`).

|                                 | Ban (`banAndSweep()` in `lib/server/staff-users.server.ts`)                      | Market ban (`banFromMarket()` in `lib/server/market-ban.server.ts`) | Unlinking an address (`unlinkCosmo()`)                              | Account deletion                           |
| ------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------ |
| accepted trades                 | disputed under a `party_banned` report, both parties but the banned one notified | carry on                                                            | block the unlink (`liveTradesBlocker()` with the address)           | block the deletion (`liveTradesBlocker()`) |
| disputed trades                 | left as they are                                                                 | left as they are                                                    | block the unlink                                                    | block the deletion                         |
| open listings                   | `removed`                                                                        | `removed`                                                           | block the unlink; the poster withdraws them first                   | `withdrawn`                                |
| pending offers they proposed    | `withdrawn` by staff                                                             | `withdrawn` by staff                                                | `withdrawn` by the user's side, nobody told                         | `withdrawn` by deletion                    |
| pending offers proposed to them | `declined` by staff, the proposer told without saying why                        | `declined` by staff, the proposer told without saying why           | `declined` by the user's side, the proposer told (`offer_declined`) | `declined` by deletion, nobody told        |

- All four run `closeOpenOffers()` inside their transaction, after the users are locked.
- `lockPartyTrade()` takes whether an action `starts` a trade (accept, counter) or `continues` one (everything else), and only the first refuses a market-banned caller. A market-banned party can therefore still send, pay, cancel, dispute, rate and chat, and staff can still extend and remind.
- A claim or accept that commits before a market ban is a trade the user already has. One that waited on the ban's lock reads it and is refused.
- An unlink ends offers as the user's own side, so their timelines carry the ordinary `withdrawn` and `declined` events.
- A completed trade at an unlinked address stays the user's by user id, so it stays in My trades and both parties can still rate it.
- How a ban works, and when it is refused `ban_trade_party`, is in [docs/auth.md](../auth.md#ban), and the market ban in [its own section](../auth.md#market-ban). How unlinking and deletion work is in [docs/accounts.md](../accounts.md#unlinking) and [its deletion section](../accounts.md#account-deletion).
