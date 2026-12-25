# Offers and counters

An offer is a trade that starts `pending` and reserves nothing until it is accepted; it is either a direct offer or counter from Trade Matches, or an offer or counter on a listing ([listings.md](listings.md#offers-on-listings)).

## Offer states

```
                          +--------------+
  $sendOffer ------------>|              |-- accept    answerer ------------------> accepted
  $counterOffer --------->|   pending    |-- decline   answerer; or a ban, a
  $claimListing --------->|              |             deletion, the listing
  (claimTerms: offer)     |  expires_at  |             ending a claimer's offer ---> declined
  $counterListingOffer -->|  now()+72h   |-- withdraw  proposer; or a ban, a
                          | nothing live |             deletion, the listing
                          +--------------+             ending a poster's counter --> withdrawn
                                 |-- counter   answerer: a new pending offer
                                 |             with parent_id -> this -------------> countered
                                 |-- expire    trade-timers,
                                 |             expires_at <= now() ----------------> expired
                                 +-- go_stale  drain: a token moved or turned
                                               untransferable; or the listing
                                               was edited -------------------------> stale

  proposer = the proposed_by side: from (a direct offer or its counter, or the poster's counter
             on a listing) or to (the claimer's offer or counter on a listing)
  answerer = the other side.  Every answer is refused once expires_at <= now().
```

- The parties' answers go through `transition()`, which checks who acts. The timers, the drain, bans, deletions and listing edits or withdrawals end offers in guarded SQL updates with the statuses from `offerTransition()`.
- Who ends an offer by a ban, an unlink of its address or a deletion depends on the user's role in it: offers they proposed are withdrawn, offers proposed to them are declined ([lifecycle.md](lifecycle.md#bans-unlinking-and-account-deletion)).

## Direct offers and counters

- `$sendOffer` (`lib/functions/trade-offers.ts`, `lib/server/trades/offer.server.ts`) takes picked tokens on both sides from Trade Matches and creates a `pending` trade with `proposed_by = from`, nothing live, and `offer_received` to the recipient.
- The sender sends from one of their linked accounts, the input's `address`, checked with `requireLinkedAddress()` and pinned as `from_address`.
- The recipient's `to_address` is derived from the `get` tokens (`preflightOffer()`): the account of theirs that holds the first one held by any of their accounts, else their primary. A `get` token anywhere else refuses `offer_unavailable { tokenId }`, so one offer never takes from two of their accounts.
- Every offer has a `get` token to derive it from, because `offerSideSchema` requires at least one objekt on each side.
- A send is refused `offer_own` to yourself, and `offer_unavailable` when the recipient has no COSMO link or no discoverable have list paired with a want list (the people Trade Matches shows).
- Trade Matches reads the sender's copies at their picked account and the partner's per linked account (`readOfferSerials()`): every account's unusable tokens in one web statement (`unusableTokensAt()`), then one indexer read per account (`readCandidates()`), because a single-owner read stops every collection early. `$fetchOfferSerials` names only the partner's accounts holding a copy asked for, and the dialog keeps the picks to one of them.
- Under the lock, both users are locked `FOR NO KEY UPDATE`. The sender must still hold their address (`cosmo_not_held`, or `cosmo_not_linked` with no link), and the recipient must not be banned, from the app or the market, and must still hold the address the preflight judged (`offer_unavailable`).
- `$counterOffer` is open only to the answerer of a direct offer. It creates a new pending offer from the counterer, its own `from` side, with `parent_id` pointing at the original and a fresh 72 hours.
- A counter keeps the original's two pinned addresses, swapped. The counterer must still hold theirs (`cosmo_not_held` or `cosmo_not_linked`), and the original's proposer theirs (`offer_unavailable`).
- The original ends `countered` with a `countered { counterId }` event, and its proposer hears `offer_countered`.
- `$counterOffer` refuses an offer on a listing `offer_unavailable` before any indexer work, since those are countered against the listing ([listings.md](listings.md#countering-an-offer-on-a-listing)).
- Accepting a direct offer (`$acceptOffer`) re-checks that both parties still hold the pinned addresses (the accepter `cosmo_not_held` or `cosmo_not_linked`, the sender `offer_unavailable`) and both sides' tokens, then moves it to `accepted` with the claim window (`CLAIM_WINDOW`, 48 h) and makes every item live.
- `$endOffer` declines (the answerer) or withdraws (the proposer). The timeline's `declined` and `withdrawn` events name the side that acted.
- Direct offers, their counters and every answer have no rate limit; a counter on a listing spends the claim's ([tooling.md](../tooling.md#rate-limits)).

## Windows

- A pending offer expires `OFFER_WINDOW` (72 h) after it was sent, judged by the database's `now()`, because nothing on chain decides when an offer ends.
- Every answer is refused `offer_expired` once `expires_at <= now()`, even before `trade-timers` has expired it (`answerOffer()` in `lib/server/trades/trade.server.ts`).
- A token that goes live in another trade leaves the offer pending; accepting it is then refused.
- Chat opens only once an offer is accepted.

## Who hears about an offer

| Event                                                                                                        | Notified                                    |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| sent, or an offer on a listing created                                                                       | the answerer (`offer_received`)             |
| accepted                                                                                                     | the proposer (`offer_accepted`)             |
| declined by the answerer, the listing ending or a ban                                                        | the proposer (`offer_declined`)             |
| countered                                                                                                    | the original's proposer (`offer_countered`) |
| expired                                                                                                      | the proposer (`offer_expired`)              |
| stale by the drain, or a claimer's by a listing edit                                                         | the proposer (`offer_stale`)                |
| withdrawn, closed by an account deletion, or a poster's counter ended by a listing edit, withdrawal or close | nobody                                      |

## What a refusal may reveal

- A refusal about the other party never says why. A token on their side is named as `offer_unavailable { tokenId }` and nothing more, which keeps their locks, live trades and ban status private.
- The caller's own token is named with its reason (`claim_token_unavailable { tokenId, reason }`), so the page can say which serial to swap.
- Ownership is checked first (`tokenRefusal()` in `packages/trades/src/holdings.ts`), so a refusal never reveals anything about a token the caller doesn't hold.
- A ban's declines tell the proposer that the offer was declined, never who was banned.
