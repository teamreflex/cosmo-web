# @apollo/serial-estimation

Estimates the serials of objekts minted after `SERIAL_CUTOFF`, when COSMO's metadata stopped carrying them. The model (digital counters, reserved ranges, coupon sets, claim blocks) and who writes serials are in [`docs/cosmo.md`](../../docs/cosmo.md#serials).

`src/` is pure functions with no I/O. apps/indexer calls them as it inserts objekts, and apps/schedules calls them in `recompute-serials` and `apply-serial-confirmations`. `decide-reprints` there uses only `collectionKind()`, to tell a redeemed coupon from a purchase.

## Contract

- `estimateSerials(collection, confirmations)` returns only the serials that differ from what is stored. Confirmations always win, and objekts minted before the cutoff keep their real serial.
- `collectionKind(slug, onOffline)` picks the model: `reserved` for physicals and the `COUPON_SETS` in `src/kind.ts`, else `sequential`.
- `findReservations()` turns ascending digital token ids into the reserved ranges between them (gaps of `RESERVATION_MIN_GAP` or more). `serial_reservation` must always equal its result over every digital mint so far, and `splitReservation()` keeps a stored range equal to it when a late mint lands inside.
- Callers load a collection's objekts, confirmations and (for `reserved`) its reservations themselves. There are three loaders: `loadReservations` in `apps/indexer/src/serials.ts`, in `apps/schedules/src/functions/recompute-serials.ts` and in `scripts/database.ts`.
- Each loader keeps its own queries and takes the steps between them from `src/reservations.ts`: `reservationSpans()` for the collection's span in each range, `tokenIdRanges()` for the id ranges to scan, and `toReservation()` for the result.
- apps/schedules' loader reads less with three more steps: `isChunked()` for the ranges where other collections change nothing, `readsAlone()` for whether a range can be read as one, and `spanGaps()` for the ids to look up when it can't ([`apps/schedules/CLAUDE.md`](../../apps/schedules/CLAUDE.md#recompute-serials)).
- `estimateAbove(anchor, objekts, confirmations)` estimates a digital collection from one objekt up, given the objekt below as the anchor. It equals `estimateSerials()` over the whole collection only while every serial up to the anchor is right, and it can't take a collection with claim blocks.

## Tests

- `turbo test --filter @apollo/serial-estimation` runs `bun test`. The estimator's tests read JSON fixtures of real collections in `tests/fixtures/`.
- An estimator test hides real serials with `hideSerials()` as if minted after the cutoff, then checks the estimate against them.
- Export a new fixture with `export-fixture.ts` ([Scripts](#scripts)).

## Scripts

Run from this directory with `INDEXER_DATABASE_URL` set. The large scans stream through `psql`, which must be installed.

| Script                                              | Does                                                                                                                                                |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bun scripts/accuracy.ts [cutoff] [minGap]`         | hides serials after a pretend cutoff, estimates them and reports accuracy; read-only                                                                |
| `bun scripts/claim-blocks.ts`                       | finds candidate claim blocks in digital collections; read-only                                                                                      |
| `bun scripts/export-fixture.ts <slug> [maxTokenId]` | writes a collection to `tests/fixtures/<slug>.json`, with serials after the cutoff as 0, because the database only holds our own estimates for them |
| `bun scripts/backfill.ts reservations`              | adds every reserved range between digital mints to `serial_reservation`; keeps stored ones                                                          |
| `bun scripts/backfill.ts confirmations`             | inserts the real serials known before `/admin/serials` existed                                                                                      |
| `bun scripts/backfill.ts serials`                   | estimates every collection with an objekt minted after the cutoff and writes the changed serials; resumable (`--dry-run`, `--batch`, `--pause`)     |

## Changing the rules

1. Change `src/`, and add a test for the case that motivated it. Export a new fixture only when no existing one walks that path.
2. Run the tests, then `scripts/accuracy.ts` against a local copy of the indexer database to check nothing else got worse.
3. If a rule needs the loaders to read something else, change the queries of all three ([Contract](#contract) lists them).
4. Stored serials change only when a collection is recomputed. apps/schedules recomputes whole collections with a pending confirmation, whole physicals and coupon sets with a recent mint, and digital collections only from their recent mints up; `scripts/backfill.ts serials` recomputes everything.

## Coupon sets and claim blocks

- New coupon set: add its regex to `COUPON_SETS` in `src/kind.ts`.
- New claim block: find it with `scripts/claim-blocks.ts`, then add it to `CLAIM_BLOCKS` in `src/claim-blocks.ts`.
