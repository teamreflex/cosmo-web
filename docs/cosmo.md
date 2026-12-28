# COSMO domain concepts

Apollo mirrors data from MODHAUS' COSMO app and the Base chain. This file covers how collections, objekts, serials, grids, COMO and gravity work, including what COSMO doesn't document and we established from on-chain data.

## Collections

A `collection` is a type of objekt. It has:

- a group (artist), e.g. tripleS, ARTMS
- one or more members, e.g. Seoyeon, Heejin ([Members](#members))
- a season, e.g. Atom01, Binary01, Cream01
- a class, e.g. First, Double, Special, Premier, Welcome
- a number, e.g. 101Z, 201Z, 320Z, 401A

About the number:

- `Z` marks a digital-only (online) objekt and `A` a physical (offline) one.
- The indexer sets `on_offline` to `offline` only when the number contains `A`, so an odd number such as `atom01-artmstest-100u` counts as online.
- The first digit hints at the class: 1 is Welcome or First, 2 Special, 3 Double, 4 Premier.
- Welcome class objekts are always 100Z.

### Members

COSMO metadata carries one `Member` trait per member, so a collection can name several.

| Collection                               | `Member` traits                 | `collection.member` |
| ---------------------------------------- | ------------------------------- | ------------------- |
| most                                     | `Xinyu`                         | `Xinyu`             |
| Unit class                               | `Xinyu`, `ChaeWon`, `S15 x S21` | `S15 x S21`         |
| `cream01-s21-325z` to `cream01-s24-325z` | `ChaeWon`, `S21`                | `S21`               |

- `collection.members` holds every trait, de-duplicated and sorted; `collection.member` holds one, the pairing label for a Unit collection.
- Member filters and search match on `members`, so a Unit collection shows under each of its members.
- Progress, the progress leaderboard and stats key on `member`, so a Unit collection counts only under its pairing label, which no member's progress page shows.
- COSMO writes the label's `x` in either case: `S1 X S13` in Cream02, `S15 x S21` in Divine02.
- `CHK_collection_members` keeps `members` non-empty with no NULLs or repeats.

### Images and colours

A collection's metadata carries a front image, usually a back image, and the card's background and text colours.

- A collection without a back image stores `back_image = ''`: about one in five, mostly tripleS Cream02 and Divine02, ARTMS Atom02, and idntt Summer26 and Autumn26. `ObjektBack` (`components/objekt/objekt-back.tsx`) recreates one from the collection's values.
- Back images are exported with the card flush left and a white margin above, below and to the right: the card spans 0 to 90.9% of the image's width across and 9.0% to 145.5% of its width down. Mirrored and COSMO-served backs share this grid, and `ObjektBack` draws on it.
- A framed physical back, such as `atom02-shion-301a`, spills its rim about 2% into the margin, and the Zero class `atom01-tokyohaus-000z` fills its whole image.
- `background_color` and `text_color` are not always `#rrggbb`: a few carry spaces, no `#`, or `rgb(r, g, b)`, which `parseColour()` in `lib/universal/colour.ts` reads.
- The objekt share card prints in the stored text colour with no contrast correction (`objektInk()` in `lib/universal/objekt-card.ts`), so a wrong colour is corrected at its source.
- A new collection's text colour is the processor's placeholder until staff correct it ([`apps/indexer/CLAUDE.md`](../apps/indexer/CLAUDE.md#metadata)). `colorFixes` in `objekt-conversion.ts` is for colours MODHAUS set wrong.

### Unobtainable collections

`collection.unobtainable` marks collections nobody can obtain any more. They are left out of progress totals and the progress leaderboard.

- The categories: test collections, minting errors, the Zero class, and one-off event rewards (anniversary, streaming, burn and self-made events).
- New collections are always inserted as obtainable; staff flag one by hand once it is known to be unobtainable.
- Flag one at `/admin/collections`, or with `UPDATE collection SET unobtainable = true WHERE slug = '...'` on the indexer database.
- Flipping the flag moves its owners' leaderboard counts (triggers on `collection`), and `sync-typesense` re-imports it on its next run ([search.md](search.md)).
- The database is the only list: `SELECT slug FROM collection WHERE unobtainable ORDER BY slug`.

## Objekts

An `objekt` is one NFT on the Base chain. Every objekt in a collection has its own serial number.

- `objekt.minted_at` is the time of whichever transfer created the row, not necessarily the mint. Check for a transfer from `0x0` before treating it as mint evidence.
- `objekt.transferable` is false when COSMO won't let the owner send it, e.g. a First class objekt locked by a completed grid. An objekt can also be minted untransferable. No event or metadata carries the flag, so the indexer reads it from the objekt contract ([`apps/indexer/CLAUDE.md`](../apps/indexer/CLAUDE.md#transferability)).
- Trades only take transferable objekts, because every trade settles through transfers the parties make in COSMO (see [`docs/trades/overview.md`](trades/overview.md)).
- A token id below the first Abstract-native mint (9,419,276) doesn't mean the objekt was minted on Polygon. Physicals keep the id reserved when they were printed, so Atom02 A objekts carry 8-9M ids yet were scanned on Abstract in late 2025.
- To split Polygon-range ids, use `on_offline`: online ones were minted on Polygon, offline ones need checking on-chain.
- An objekt has the same token id on Abstract and Base, because MODHAUS re-minted Abstract's objekts under their own ids.
- Some stored objekts don't exist on Base, where `ownerOf` reverts for them: nearly all those spun before the move, and a few percent of the rest, which the bulk re-mint skipped. MODHAUS re-mints skipped ones later, so a mint on Base can be of an objekt already stored.

### Spin

"Spin" is an in-app gacha that takes one objekt and mints a random one of the same artist and season in its place, or nothing.

- Spun objekts are transferred to `Addresses.SPIN`, a sink with no outgoing transfers. They stay real rows owned by that address, not deletions.
- An objekt of any class can be spun.
- A reward is minted without the COMO its class grants. Purchases and grid rewards are minted with it, which `transfer.como` records.
- The reward is an ordinary mint to the spinner. Nothing on-chain links it to its spin, so the transfers page pairs the two by time, artist, season and class (`pairSpins()` in `lib/universal/transfer-grouping.ts`).
- The classes a spin can mint are established from on-chain data and held by `isSpinReward()` in `lib/universal/spin.ts`. Every other class, such as Double, reaches a spinner some other way.

| Class                   | Spins that mint it                                  |
| ----------------------- | --------------------------------------------------- |
| First (Basic for idntt) | all                                                 |
| Premier                 | all, in a season that has the class                 |
| Special                 | idntt; tripleS before Binary02; ARTMS before Ever01 |
| Unit                    | idntt                                               |

## Serials

COSMO numbers objekts differently per kind.

- **Online (Z) objekts are minted on the fly.** The token id is a global mint counter and the serial a per-collection one, so serial order follows token-id order. Grid rewards mint the same way.
- **Polygon-era gaps are permanent.** Objekts spun on Polygon were never re-minted when COSMO moved chains, so counting from 1 is wrong for old collections (cream01-mobius-club-321z has 8,889 rows but a max serial of 12,483).
- **Offline (A) objekts are reserved as token-id ranges per print run**, before anyone scans them. A reservation is a stretch of ids with no online mints in it, allocated in 100-id chunks (some in 50s). A range shared by several collections splits between them on 50s.
- Inside a chunk `id - serial` is constant, and serials carry on across a collection's chunks in reservation order, counting ids nobody has scanned yet. Reprints get a later range (every atom02-\*-352a got one about 2,000 ids after the first).
- **Coupon sets are the only Z exception.** Their ids and serials are allocated when the QR coupons are printed and minted on redemption, so they follow the offline model and unredeemed coupons leave holes. `COUPON_SETS` in `packages/serial-estimation/src/kind.ts` is the list. The collection number is no signal, because regular collections reuse the same numbers.
- **Claim blocks mix the two.** COSMO can allocate a digital collection a block of serials in 100-id chunks and mint them as claims over the following months, while ordinary mints carry on above it. The whole block counts towards later serials, claimed or not (each atom02-{heejin,haseul,kimlip,jinsoul,choerry}-101z holds a 400-serial block). `CLAIM_BLOCKS` in `packages/serial-estimation/src/claim-blocks.ts` is the list.
- **COSMO's counter is not perfectly monotonic.** Serials occasionally permute within one mint transaction (±1 on about 0.2% of pairs), and COSMO sometimes assigns a serial without ever minting the objekt, mostly on incident days. Neither shows on-chain.

```
  token id ->

  digital mints   o o o o                                          o o o
                        lo                                         hi
                        |<-------- reserved range (lo, hi) -------->|
                        |  gap between digital mints >= 20 ids      |
                        |                                           |
  chunks (100 ids)      [  chunk 1  ][  chunk 2  ][  chunk 3  ]
  scans of 301a          x  x   x                  x x

  serial = chunk's first serial + (id - chunk start)
  chunk's first serial: from known serials in the chunk (majority vote),
                        else chained from neighbouring chunks (+/- size),
                        else #1 at the first chunk with a scan
  unscanned chunk 2 still counts: chunk 3 starts at chunk 1's start + 200

  late digital mint at id L inside (lo, hi):
     (lo, hi)  -->  (lo, L) and (L, hi), keeping only gaps >= 20
```

### Where real serials come from

- COSMO's v1 API (`api.cosmo.fans/objekt/v1/*`) is gone. The v3 metadata endpoint (`/bff/v3/objekts/nft-metadata/{id}`) has no serial; the `#N` in its `name` is the token id.
- Nothing on-chain carries a serial: `mint` and `mintBatch` take none and no event emits one.
- The only other sources are the COSMO app itself (users reading their own objekts, or traffic captured with `apps/proxy`) or MODHAUS restoring serials in v3.

### The cutoff

- `SERIAL_CUTOFF` (2026-06-04 08:07:05 UTC) is the mint time of the last objekt with a real serial.
- It is a mint time rather than a token id, because physicals are scanned long after their ids are reserved.
- Every serial on an objekt minted after it is an estimate unless `serial_confirmation` holds the real one. There is no per-row marker; the cutoff is the marker.

### Estimated serials

`@apollo/serial-estimation` holds the rules (see [its README](../packages/serial-estimation/README.md)).

- Digital collections are numbered in token-id order, continuing from the last real or confirmed serial, or from #1 for a collection that started after the cutoff.
- Physicals and coupon sets are numbered by position in their chunk, as drawn above. `serial_reservation` holds the reserved ranges.
- `serial_confirmation` holds real serials users report, entered by staff at `/admin/serials`. A confirmation fixes its objekt and re-anchors the rest of the collection.
- Mints don't reach the chain in token-id order: under load a lower batch can land seconds after higher ids, which shifts every digital serial above it.

```
  staff                    apps/web                     indexer DB
  -----                    --------                     -------------------------
  /admin/serials  ------>  confirm a serial  -------->  serial_confirmation
                                                               |
  apps/indexer, each chunk                                     |
  new digital mints  ----> open or split ranges ------> serial_reservation
  new objekts after cutoff -> estimate, set serial ---> objekt.serial (insert)
  late digital mint  ----> renumber stored digital ---> objekt.serial (update)
                                                               ^
  apps/schedules                                               |
  apply-serial-confirmations  every 5 min: collections  -------+
                              whose confirmation != serial     |
  recompute-serials           daily 08:00 Pacific/Auckland: ---+
                              collections with a mint in the last 25 h
                              (the only repair for physicals)

  all three call estimateSerials() from @apollo/serial-estimation
```

Accuracy, measured by hiding real serials after a pretend cutoff (`packages/serial-estimation/scripts/accuracy.ts`):

| Collections                       | Exact       | Within ±2 |
| --------------------------------- | ----------- | --------- |
| physicals                         | about 99%   |           |
| digital, started after the cutoff | about 98.5% | 99.7%     |
| digital, older, five months out   | 95%         | 99%       |

- Older digital collections drift over months because of serials COSMO assigned without minting. One confirmation removes the drift before it.

## Grids

A `grid` is collecting all 8 (or 4) First class objekts of a member, per season and then per edition. The rules per artist are in `apps/web/src/lib/universal/grid.ts`.

- 1st edition: First class 101-108 and Special class 201 and 202.
- 2nd edition: First class 109-116 and Special class 203 and 204.
- 3rd edition: First class 117-120 and Special class 205 and 206.
- Completing a grid locks the chosen First class objekts to the account and grants one of the two matching Special class objekts at random.
- The lock and the grant are separate transactions, up to 4 seconds apart in either order, and one lock call covers the whole grid. An account can complete its next grid 4 seconds later.
- A grid completed with physical (A) objekts grants a Z Special class, never an A one.
- Untransferable or unsendable objekts can't complete a grid.
- Exceptions: tripleS Atom01 2nd edition Specials are 216 and 217, and 3rd edition Specials are 218 and 219.
- idntt grids take Basic class objekts instead of First, have only a 1st edition, and grant 301 or 302. idntt also has a unit tier at collection number 401, which the grid page tracks separately.

## Reprint Series

The Reprint Series (RS) is MODHAUS' re-release of the digital objekts of tripleS' and ARTMS' 01 seasons, Atom01 to Ever01, on sale from 2026-12-28 00:00 KST.

- COSMO marks RS objekts only inside its app: neither the metadata nor the contract tells one from an original. Apollo infers it from how each objekt was obtained, which the COMO minted with it shows.
- Every digital First and Premier of those seasons is reprinted, but only some Doubles. MODHAUS lists those Doubles at `reprint.mod-haus.com/artms` and `/triples`, and `hasReprint()` in `@apollo/cosmo/reprints` holds a copy.
- Of the Specials, only the ones a [grid](#grids) grants are reprinted, and spins mint no others.
- Spinning an RS objekt gives an RS objekt, and a grid with any RS First in it grants an RS Special.
- `decide-reprints` in apps/schedules decides each mint, oldest first, and stores it in `reprint_decision` ([`apps/schedules/CLAUDE.md`](../apps/schedules/CLAUDE.md#decide-reprints)).

| COMO | Class                 | `decided_by` | RS when                                                  |
| ---- | --------------------- | ------------ | -------------------------------------------------------- |
| some | First or Premier      | `bought`     | always                                                   |
| some | Double in the lineup  | `bought`     | always                                                   |
| some | Special a grid grants | `grid`       | any First locked for the grid is; `unknown` with no lock |
| some | any other             | `unknown`    | never                                                    |
| none | Double                | `unknown`    | never, because spins never mint one                      |
| none | any other             | `spun`       | the spun objekt is; `unknown` with no spin               |

- A Double outside the lineup reaches people some other way, such as a [printed QR coupon](#serials) being redeemed.
- MODHAUS can add a Double to the lineup. Until `hasReprint()` has it, its copies are stored as `unknown` with COMO, so look for those.
- The rule assumes that RS objekts are minted into the original collections and that buying one grants COMO as any purchase does. If a sale grants none, its mints pile up as `unknown` with 0 `como`.
- About 1 to 2% of the mints without COMO have no spin before them. Some look like giveaways.
- An objekt without a row isn't RS: it is physical, of another season, minted before the sale, or minted in the last few minutes.

## COMO

`COMO` is the currency spent on gravity votes. Each artist has its own COMO token, and balances are tracked per owner and token from the COMO contract's transfers, leaving out the system addresses in `Addresses`.

Each objekt grants COMO by class. For tripleS and ARTMS, Premier and Special objekts grant their amount again every month while held. idntt has no monthly grants.

| tripleS and ARTMS class | COMO | Monthly |
| ----------------------- | ---- | ------- |
| First                   | 1    | no      |
| Double                  | 2    | no      |
| Premier                 | 2    | yes     |
| Special                 | 1    | yes     |
| Welcome                 | 1    | no      |
| Motion                  | 2    | no      |
| Unit                    | 4    | no      |

| idntt class | COMO |
| ----------- | ---- |
| Basic       | 1    |
| Event       | 2    |
| Special     | 6    |
| Unit        | 12   |
| Motion      | 2    |

## Gravity

Gravity events are polls where users place COMO on candidates, such as the next song to release or the members of a sub-unit.

- A vote is a `Voted` log on the gravity contract. Its candidate stays hidden until COSMO calls `reveal`.
- A `reveal` call carries a poll, a list of candidates and an offset: entry `i` is the candidate of the poll's vote at position `offset + i`, in on-chain order.
- A gravity contains one or more polls. Multi-day "grand" gravities (e.g. Two Big WAVes) have one poll per day.
- The contract has no notion of slots or pairings: every poll is a flat candidate list, so multi-pick formats enumerate each pairing as its own candidate (`HeeJin·HaSeul`, `HeeJin·KimLip`, ...).
- A combination poll (`combination-poll`) makes two picks per vote, one per slot. The vote's COMO counts once in every slot, so each slot's column sums to the poll total.
- A unit poll (`unit-poll`) races the pairings directly. COSMO reports it in the single-poll shape (plain `choices`, `selectedContent`, `votedChoice` results) plus a `memberImages` alias-to-card map, with no slot metadata. The member roster is a separate request.
- Every combination poll so far ran on Polygon and is fully revealed, so live reveal handling has only ever run against single polls.
- Every chain's votes live in the indexer's `vote`, each row marked with its `chain`. Polygon polls are all finished.
- A Polygon vote's `from` is the voter's address on the last chain COSMO re-minted the account's objekts on: Base, otherwise Abstract, otherwise the Polygon address. 896 voters were never re-minted on Abstract.
- A Polygon vote with a null `candidate_id` was never revealed and never will be, so Polygon summaries leave those votes out.
- tripleS poll 59 (`Quaterfinal #1`) has 20 such votes, because the operator revealed positions 2721-2740 twice and the contract counted itself done. Apollo's total for it is 29 COMO below the on-chain result.
- 44 Polygon polls in `vote` match no COSMO poll: they are MODHAUS' test polls, and nothing reads them.
- COSMO doesn't say which chain a poll ran on, so it follows from when its gravity ended (`chainAt()` in `@apollo/util`). No gravity is open across the move from Abstract to Base, so a poll's votes are all on one chain.
- A poll's rows in `vote` are found by `(chain, token_id, poll_id)` (`indexedPoll()` in `apps/web/src/lib/server/gravity.server.ts`), because Polygon's on-chain poll ids overlap the later chains'.
- `block_number` and `log_index` order votes within one chain only, because Base's block heights are below Abstract's. Every vote query stays inside one poll's `(chain, token_id, poll_id)`.
- A `reveal` call can end partway through a block, so a cursor over revealed votes holds both `block_number` and `log_index` (`RevealCursor` in `apps/web/src/lib/client/gravity/types.ts`).
- On Abstract and Base, the on-chain poll id is COSMO's poll id, so an artist's Base polls continue Abstract's numbering.
- On Polygon, the on-chain id differs: gravity 2 uses COSMO's id minus 1, gravities up to 11 use COSMO's id, and later gravities use `pollIdOnChain` (`polygonPollId()` in `apps/web/src/lib/server/gravity.server.ts`).
- Gravities are always posted within a day or two of their start; far-future poll dates never occur.
- A poll's results are final once voting has ended and none of its votes is unrevealed, so a poll nobody voted in is final as voting ends. The page decides it in `useReveals()` (`apps/web/src/lib/client/gravity/hooks.ts`) and the share card in `resultsFinal()` (`apps/web/src/lib/universal/gravity-card.ts`), which shows no totals before then; change them together.
- A gravity's share card (`/api/og/gravity/$artist/$id`, `apps/web/src/lib/server/gravity-card.server.tsx`) reads the web database's gravity, poll and candidate rows and the indexer's votes rather than COSMO's gravity, so an unfurl asks COSMO for nothing but the artists `$fetchArtists()` caches.
- Ten banner URLs in `gravities.image`, from December 2024 to February 2025, hold spaces and Hangul garbled to Latin-1, which is how COSMO's storage names them: fetched as stored, they resolve, and repaired, they 404.
- The web implementation (era branching, aggregation, slot model) lives in `apps/web/src/lib/server/gravity.server.ts` and `apps/web/src/lib/client/gravity/`.
