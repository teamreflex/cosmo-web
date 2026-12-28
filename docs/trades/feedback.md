# Feedback, limits and notices

Windows are constants in `packages/trades/src/timers.ts`, listing limits in `caps.ts` and range limits in `range.ts`, each with a comment saying what it bounds. Read them from there, as the market notice and the composer do.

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

- The feedback page reads the profile's pool (`feedbackPool()`): every address its user links, or the address alone when nobody does, so each of their profiles shows the same list and totals.
- A badge beside a named user (on the feed, a listing or trade page) is their total from `readUserReps()`, one grouped statement per page.
- The share positive is taken from the summed counts, never averaged over the addresses' shares.

## The profile chip

The profile header links to the feedback page with a chip (`components/feedback/profile-feedback-chip.tsx`) that reads the profile's pool.

- It shows counts until the pool is large enough for a share positive to mean something (`FEEDBACK_ESTABLISHED`), because one negative swings a short history's share too far.
- The "new" tag is decided on the server (`$fetchFeedbackSummary`), because a clock read during render could differ between the server's HTML and hydration.

## Notices

The market has two dismissable notices, each remembered per browser in an httpOnly cookie of its name (`lib/functions/market-notice.ts`).

| Notice                | Shown                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------- |
| `market-notice`       | a guide to trading on the market and listing pages, signed out or not (`components/market/market-notice.tsx`) |
| `range-offers-notice` | the composer's dialog before a listing starts taking offers ([listings.md](listings.md#the-composer))         |

- Bumping a notice's version in `NOTICE_VERSIONS` shows it to everyone again.
- The `/market` route reads every notice cookie on the server in one call (`dismissedNoticesQuery`), so SSR renders the dialog open or closed without a flash.
- The guide's numbers come from `CLAIM_WINDOW` and `FEEDBACK_WINDOW_DAYS`, so its copy can't drift from the rules it describes.
