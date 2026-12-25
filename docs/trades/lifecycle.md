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
4. A cancel: `trade_cancel_started` once anything is sent or a payment marked paid or confirmed (`isDelivered()`), including a token the indexer shows at its receiver before the drain recorded it (`itemStatus() === "arrived"`). A payer who marked paid says the money left them, so they dispute instead.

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
- Anything sent or paid clears a request made before it, so nobody agrees to a cancel asked of a different trade: `transition()` returns a cleared state for every item event and a staff extend, and each writer stores it with a `cancel_request_cleared` event where `cancelRequestCleared()` says so (`clearCancelRequest()` on the web, the drain for arrivals, `$staffExtendTradeDeadline` in the update that re-accepts the trade). A party's dispute and the deadline keep a request; a ban's dispute clears it, leaving the trade to staff.
- `partyAction()` refuses asking and agreeing with `trade_transfer_pending` while a token is at its receiver before the drain recorded it, because the drain is about to clear the request. Like a cancel's, that check reads the indexer before the lock, so it's best effort; the page shows Cancel disabled meanwhile.
- Agreeing on a disputed trade resolves its open reports (`resolveReportsAsParties()`), as [moderation.md](../moderation.md) describes.
- A mutual cancel can't be rated ([feedback.md](feedback.md)), and Apollo can't see anything sent back, so the dialogs leave any return to the parties. A returned pool objekt doesn't rejoin its listing.

## Accepting a different copy

`$acceptSubstitute` (`lib/functions/trades.ts`) is an objekt's receiver accepting another copy of its collection in place of the pinned token; `$fetchSubstituteCandidates` lists the copies they can pick. Both read through `lib/server/trades/substitute.server.ts`.

- A copy is a transfer to the receiver's pinned address from any account, since people trade from several, stamped between `accepted_at` (less a minute of clock slack) and the drain's watermark. The watermark bound means the drain has already recorded any pinned arrival that transfer was, and keeps out a hot-block transfer until it settles.
- A transfer already recorded on any item, as a pinned arrival or an accepted copy, can't be accepted again. The partial unique index serialises two accepts of one transfer, which `FOR SHARE` party locks alone don't.
- It goes through `partyAction()` like a payment confirmation: `trade_status_changed` when the trade is neither accepted nor disputed or the caller sends the objekt, then `trade_deadline_passed` on an accepted trade past its deadline. A transfer that no longer fits is `substitute_unavailable`.
- It writes the copy onto the item ([data-model.md](data-model.md#items-trade_offer_items)), a `substitute_accepted` event, and settles the item as a drained arrival would: on an accepted trade the last item done completes it with `endTrade()`, a `completed` event and `trade_completed` to both, and otherwise it bumps `updated_at` and notifies nobody. A disputed trade records it and stays with staff.
- Nothing detects a different copy on its own: a receiver who never accepts one can still cancel, and the deadline judges the pinned tokens only.

## Payments

`$confirmPayment` (`lib/functions/trades.ts`) is the payment's recipient saying it arrived, and by which of the listing's methods; `$markPaid` is its sender saying they paid.

- Only the recipient's confirmation settles a payment: `isDone()` and completion ignore the paid mark.
- The paid mark counts wherever the payer could be out of pocket (`isDelivered()`): it stops a cancel, and a payment marked paid and not confirmed disputes the trade at its deadline instead of timing it out.
- `$markPaid` passes the same gate as a confirmation, then is refused `trade_status_changed` from anyone but the sender, a second time, or once the payment is confirmed. It stamps `marked_paid_at`, writes a `marked_paid` event and notifies nobody.
- `$confirmPayment` goes through `partyAction()` like a cancel: `trade_status_changed` when the trade is neither accepted nor disputed, then `trade_deadline_passed` on an accepted trade past its deadline, whoever calls, then `trade_status_changed` when the caller sends the payment rather than receives it, then `payment_method_unaccepted` for a method outside the trade's `payment_methods`, which the claim copied from the listing.
- A disputed trade records the confirmation, since its clock is stopped, and stays disputed for staff.
- It stamps `confirmed_at` and `method` and writes a `payment_confirmed` event. When that settles an accepted trade it ends it here with `endTrade()`, a `completed` event (`by: null`) and `trade_completed` to both parties, as the drain does for a last token; otherwise it notifies nobody.
- Until it is confirmed a payment is owed: the party who pays can cancel until they mark it paid or anything else starts, its recipient can only ask the payer to agree to cancel, and a deadline with nothing sent and the payment neither confirmed nor marked paid times the trade out. A deadline with an objekt sent, a payment confirmed or a payment marked paid, and something still owed, disputes it.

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

## Events, notifications and live updates

- Every change writes its `trade_messages` event and its notifications in the same transaction as the status change, so neither can disagree with the trade.
- Notifications skip recipients with an active ban, and every recipient's user row is locked in that transaction, because the notification's foreign key takes `FOR KEY SHARE` on it ([docs/locking.md](../locking.md)).
- After the commit, the writer publishes the trade's id on Redis `trade-events` (`publishTradeUpdates()`), and apps/chat re-reads the trade for open trade pages. Publishing before the commit would show stale state.
- In apps/schedules, notifications go in through `insertTradeNotifications` inside the transaction, because the web client there has one connection ([apps/schedules/CLAUDE.md](../../apps/schedules/CLAUDE.md)).
- No writer sends email. `send-notification-emails` reads the committed rows a minute later ([notification-emails.md](notification-emails.md)).

## Timers' decisions

`trade-timers` runs every minute; its locking and batching are in [apps/schedules/CLAUDE.md](../../apps/schedules/CLAUDE.md).

- A deadline is judged against the drain's watermark, `list_drain_cursor.chain_time`, never `now()` (`isTimedOut()`). A transfer stamped before the deadline but drained late still counts, because the watermark only reaches the deadline once that transfer is drained.
- With no watermark yet, nothing times out.
- It times out a trade where nothing was done: no token arrived and no payment was confirmed or marked paid. The picks stay in the listing's pool.
- It disputes a trade where something was done or a payment marked paid, and something is still owed, since a side may be out of pocket (`disputeAtDeadline`). The `deadline_passed` report names as reporter the side that did everything it owed, a payment marked paid counting (`waitingSide()`), or nobody when both did part.
- Once the due trades have ended, `closeSpentListings` judges each listing they came from ([listings.md](listings.md#listing-lifecycle)).
- A pending offer expires on `now()` instead ([offers.md](offers.md#windows)).
- Pending offers on a listing that is no longer open end: the claimer's offers and counters declined `by: "listing"` with `offer_declined` to the claimer, the poster's own counters `withdrawn` by `from`, unannounced. A fill or break closes a listing without locking its offers, so this pass cleans up after it, and `$acceptOffer` refuses such an offer `listing_closed` until then.

## Disputes and staff actions

Staff act through `lib/functions/staff-trades.ts`: a cancel, complete or extend runs in `actOnTrade()` and a reminder in `remindTradeParty()`, both in `lib/server/staff-trades.server.ts`.

- Staff can't act on their own trades (`trade_own`).
- Each action names the dispute report it was taken from (none for an undisputed trade), and is refused `trade_status_changed` if `dispute_report_id` has changed since.
- Each action writes a staff audit row in its transaction, and a cancel, complete or extend also resolves the trade's open reports there. How trade reports relate to other reports is in [docs/moderation.md](../moderation.md).
- `$staffCancelTrade` cancels any accepted or disputed trade. The trade page's dialog requires a note, but the server also accepts a cancel without one.
- `$staffCompleteTrade` completes a disputed trade whatever its items have done.
- `$staffExtendTradeDeadline` gives a disputed trade a new deadline from `extendedDeadline()`: the time it had left when it was last frozen, plus 24, 48 or 72 hours. It returns to `accepted` with `dispute_report_id` and any request to cancel cleared.
- An extend completes the trade instead when everything has arrived. Otherwise it is refused `trade_party_banned` while a party is banned, because they couldn't sign in to finish it.
- `$staffRemindTradeParty` (`remindTradeParty()`) tells one party of an accepted or disputed trade that it is waiting on them: a `party_reminded` event both parties read, and a `trade_reminder` notification to that party, which is [mailed whatever their settings](notification-emails.md#staff-reminders). The trade and its reports stay as they are.
- A reminder is refused `trade_reminder_unreachable` for a party whose account is gone or banned, and `trade_reminder_recent` within `REMINDER_GAP_HOURS` of the last one to that party, read from the trade's `party_reminded` events.
- `/admin/reports` offers complete and extend to `resolve-dispute` holders, cancel to `cancel` holders, and a reminder per party to `remind` holders.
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

## Item status and next steps

- `itemStatus()` in `transfers.ts` is what the trade page shows per objekt: `sent` (the drain recorded it), `arrived` (at its receiver before the drain saw it), `waiting`, `not_started` (pending offer), `moved`, `untransferable`, or `not_sent` on an ended trade. An accepted copy reads `sent`; the page names it from the view's `substitute`.
- `paymentStatus()` is the same for a payment: `confirmed`, `paid` (marked by its sender), `waiting`, `not_started` or `not_confirmed`, since Apollo never sees the money move.
- `nextStep()` decides what My trades marks as waiting on you, and which step it names: answering a pending offer you didn't propose, or on an accepted trade before its deadline passes the watermark, sending the tokens you still owe, then marking paid a payment you send, or confirming a payment you are owed.
- The trade page offers Mark paid and Confirm received where `partyAction()` allows them, as it does Cancel and Open dispute, and a "wrong serial?" link under a `waiting`, `moved` or `untransferable` objekt the viewer is owed.
