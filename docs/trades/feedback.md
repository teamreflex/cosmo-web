# Listing limits, feedback and notices

Windows are constants in `packages/trades/src/timers.ts`, listing limits in `caps.ts`, and range limits in `range.ts`; read them from there, since the market notice and the composer do.

## Listing limits

| Limit                                                 | Constant              | Value           |
| ----------------------------------------------------- | --------------------- | --------------- |
| tokens in one listing's pool, and picked by one claim | `MAX_POOL`            | 100             |
| tokens on one side of a direct offer                  | `MAX_OFFERED`         | 50              |
| options the claimer picks from                        | `MAX_LISTING_OPTIONS` | 3               |
| want rows per option                                  | `MAX_WANT_ROWS`       | 10              |
| objekts one row asks for                              | `MAX_PER_ROW`         | 20              |
| objekts per option's unit, units or objekts per claim | `MAX_TOTAL_WANTED`    | 30              |
| collections in a choice row                           | `MAX_CHOICE_OPTIONS`  | 30 (at least 2) |
| values in one range column                            | `MAX_RANGE_VALUES`    | 64              |
| ranges in one range row                               | `MAX_RANGE_CLAUSES`   | 4 (at least 1)  |
| note length                                           | `MAX_NOTE_LENGTH`     | 500             |

## Rate limits

The limits on posting, editing, claiming, cancelling, disputing and rating are in the table in [docs/tooling.md](../tooling.md#rate-limits). Direct offers, their counters and offer answers have none ([offers.md](offers.md)).

## Ratings

- The parties of a completed trade, or of one staff cancelled, can rate each other for `FEEDBACK_WINDOW_DAYS` (14) after it ends (`feedbackOpening()`). The window equals `CHAT_RETENTION_DAYS`, so it closes as the chat is blanked.
- A party-cancelled trade can't be rated: a party cancels alone only before anything is sent, and a cancel both parties agreed to (`both`) blames neither.
- A timed-out trade can't be rated, because a trade times out only when neither side sent anything, so neither stands out.
- A disputed trade waits for staff to end it.
- Each party rates once per trade (`trade_feedback_trade_side_idx`). A rating shows at once, can't be edited, and notifies the rated party.
- A rating counts toward the score only when the trade completed, a token arrived or a payment was confirmed (`feedbackScored()`), so a staff-cancelled trade with nothing sent stays on record without farming score.
- Ratings and `user_feedback_stats` are keyed by the rated party's pinned COSMO address, so they follow the address through unlinking, account deletion and relinking. Whoever links an address next inherits its ratings, negatives included.
- The stats are updated by one atomic upsert in the rating's transaction (`addFeedbackStats()`), so concurrent ratings of one address queue on its row. The score is positives minus negatives.
- Staff with `feedback: ["remove"]` remove a rating by stamping `removed_at`, which takes a scored rating back out of the stats.

## Totals

Ratings show on `/@{username}/feedback`, with badges on listings and trades, each summed over the addresses a user links now.

- The feedback page reads the profile's pool (`feedbackPool()`, a CTE in each of its two statements): every address its user links, or the address alone when nobody does, so each of their profiles shows the same list and totals.
- An entry on the feedback page names the account it was for while the pool holds more than one.
- A badge beside a named user (on the feed, a listing or trade page) is their total from `readUserReps()`: one grouped statement per page, run once the page's rows are known. A rater's score on the feedback page is the same sum, taken laterally in the entries statement (`readFeedbackEntries()`).
- The share positive is taken from the summed counts, never averaged over the addresses' shares.

## The profile chip

The profile header links to the feedback page with a chip (`components/feedback/profile-feedback-chip.tsx`) that reads the profile's pool.

- It shows each rating's count until the pool has `FEEDBACK_ESTABLISHED` positive and negative ratings, then the share positive, because one negative swings a short history's share too far.
- It tags the profile "new" while its pool has fewer than `FEEDBACK_NEW_RATINGS` visible ratings and the first is under `FEEDBACK_NEW_DAYS` old (`feedbackReadsNew()`). `$fetchFeedbackSummary` decides it on the server, because a clock read during render could differ between the server's HTML and hydration.
- Its hover card opens only on a pointer that hovers; on a touch screen a tap follows the link.

## Notices

The market has two dismissable notices, each remembered per browser in an httpOnly cookie of its name (`lib/functions/market-notice.ts`).

| Notice                | Shown                                                                                                                                                                                       | Dismissed by                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| `market-notice`       | a stepped guide to trading in an alert dialog on `/market`, `/market/collections` and listing pages until the visitor accepts it, signed out or not (`components/market/market-notice.tsx`) | "Start trading" on its last step |
| `range-offers-notice` | the composer's dialog before a listing starts taking offers ([listings.md](listings.md#the-composer))                                                                                       | its "Don't show this again" box  |

- `$dismissNotice` sets the notice's cookie to its version in `NOTICE_VERSIONS` for a year (`useDismissNotice()` in `hooks/use-dismiss-notice.ts`).
- The `/market` route reads every notice cookie on the server in one call (`$fetchDismissedNotices`, `dismissedNoticesQuery`), so SSR renders the dialog open or closed without a flash.
- Bumping a notice's version in `NOTICE_VERSIONS` shows it to everyone again.
- The `?` beside the market title (`MarketNoticeButton()`) reopens the market notice's guide on `/market` and `/market/collections` with Done in place of "Start trading", leaving the cookie alone.
- The market notice's numbers come from `CLAIM_WINDOW` and `FEEDBACK_WINDOW_DAYS`, so its copy can't drift from the rules it describes.
