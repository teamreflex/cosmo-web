# COSMO domain concepts

Apollo mirrors data from MODHAUS' COSMO app and the Base chain. This file covers how collections, objekts, serials, grids, COMO and gravity work, including what COSMO doesn't document and we established from on-chain data. Seasons, classes, grid editions and COMO amounts differ by artist: see [tripleS and ARTMS](#triples-and-artms) and [idntt](#idntt).

## Collections

A `collection` is a type of objekt. It has:

- a group (artist), e.g. tripleS, ARTMS
- one or more members, e.g. Seoyeon, Heejin ([Members](#members))
- a season, e.g. Atom01, Winter26
- a class, e.g. First, Basic, Special, Premier, Welcome
- a number, e.g. 101Z, 201Z, 320Z, 401A

About the number:

- `Z` marks a digital-only (online) objekt and `A` a physical (offline) one.
- The indexer sets `on_offline` to `offline` only when the number contains `A`, so an odd number such as `atom01-artmstest-100u` counts as online.
- The first digit hints at the class, and the same digit means different classes for [tripleS and ARTMS](#classes-of-triples-and-artms) and [idntt](#classes-of-idntt).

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
- COSMO's artists response leaves out a member who has left, and never listed the candidates idntt's find id Gravity didn't choose, while the objekts of both remain. `withFormerMembers()` (`apps/web/src/lib/universal/former-members.ts`) adds them to the roster `$fetchArtists()` serves, and `MemberFilter` lists them in a menu at the end of their artist's row.
- A former member's photo is our own copy in `apps/web/public/members`, because COSMO can delete theirs.
- An alias (`S1`, `id6`) passes from a member who has left to a new one, so an alias alone doesn't name anyone. `buildUnitLedgers()` reads a Unit's from the names in its `members`, and the gravity page reads a poll's from `membersAt()` the poll's start, because Unit polls give no names.
- The indexer's `member` table, which sorts objekts by member, keeps the row of a member who has left, because `sync-members` only upserts. The find id candidates have none, so they sort last.

### Images and colours

A collection's metadata carries a front image, usually a back image, and the card's background and text colours.

- A collection without a back image stores `back_image = ''`: about one in five, mostly tripleS Cream02 and Divine02, ARTMS Atom02, and idntt Summer26 and Autumn26. `ObjektBack` (`components/objekt/objekt-back.tsx`) recreates one from the collection's values.
- Back images are exported with the card flush left and a white margin above, below and to the right. Mirrored and COSMO-served backs share this grid, and `ObjektBack` draws on it.
- A member's back carries their signature, at the same size and place in every class and season but for a few from Cream01 (Nien's changed at Divine01). A group's back has a logo there, which the recreation leaves out.
- `public/objekt-back/signatures` holds a trace of each member's signature. A new member needs a file there and a name in `SIGNED_MEMBERS` (`lib/universal/objekt-signature.ts`), in the order COSMO numbers the members.
- A signature file is a 600 x 480 px window of the 1083 px wide export, flush left and 940 px from its top, so every one is drawn in the same box.
- A Unit back carries both members' signatures, smaller, each placed by hand. `ObjektBack` draws every pair in the average places.
- `background_color` and `text_color` are not always `#rrggbb`: a few carry spaces, no `#`, or `rgb(r, g, b)`, which `parseColour()` in `lib/universal/colour.ts` reads.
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

- `objekt.minted_at` on an older row can be the time of a transfer that wasn't the mint, so check for a transfer from `0x0` before treating it as mint evidence.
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
| Unit                    | idntt before Cool27                                 |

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

  all three number with @apollo/serial-estimation
```

- Estimates are exact for 98 to 99% of physicals and of digital collections started after the cutoff (`packages/serial-estimation/scripts/accuracy.ts` measures it). Older digital collections drift over months because of serials COSMO assigned without minting, and one confirmation removes the drift before it.

## Grids

A `grid` is a set of one member's First class objekts (Basic for idntt) from one season and edition, which COSMO exchanges for a Special. The sets are in [tripleS and ARTMS](#grids-of-triples-and-artms) and [idntt](#grids-and-units-of-idntt), and `apps/web/src/lib/universal/grid.ts` holds them in code.

- Completing a grid locks the chosen objekts to the account and grants one of the edition's two Specials at random.
- The lock and the grant are separate transactions, up to 4 seconds apart in either order, and one lock call covers the whole grid. An account can complete its next grid 4 seconds later.
- A grid completed with physical (A) objekts grants a Z Special, never an A one.
- Untransferable or unsendable objekts can't complete a grid.

## tripleS and ARTMS

Both artists use the same seasons, classes and grids, each on its own calendar.

- The seasons cycle through Atom, Binary, Cream, Divine and Ever, after which the number goes up: Ever01 is followed by Atom02.
- Collectors shorten a season to its first letter, once per season number, joined to the collection number: `AA101Z` is Atom02 101Z.

### Classes of tripleS and ARTMS

| Class   | Numbers               | COMO | Monthly |
| ------- | --------------------- | ---- | ------- |
| Welcome | 100                   | 1    | no      |
| First   | 101 to 120            | 1    | no      |
| Special | 201 up                | 1    | yes     |
| Double  | 300s, but for a few   | 2    | no      |
| Premier | 401 up                | 2    | yes     |
| Motion  | 501 up                | 2    | no      |
| Unit    | 601 up (tripleS only) | 4    | no      |
| Zero    | 000 (tripleS only)    | -    | no      |

- A monthly class grants its amount again every month while the objekt is held.

### Grids of tripleS and ARTMS

| Edition | First class | Special class | Special class in tripleS Atom01 |
| ------- | ----------- | ------------- | ------------------------------- |
| 1st     | 101 to 108  | 201, 202      | 201, 202                        |
| 2nd     | 109 to 116  | 203, 204      | 216, 217                        |
| 3rd     | 117 to 120  | 205, 206      | 218, 219                        |

### Reprint Series

The Reprint Series (RS) is MODHAUS' re-release of the digital objekts of tripleS' and ARTMS' 01 seasons, Atom01 to Ever01, on sale from 2026-12-28 00:00 KST.

- COSMO marks RS objekts only inside its app: neither the metadata nor the contract tells one from an original. Apollo infers it from how each objekt was obtained, which the COMO minted with it shows.
- Every digital First and Premier of those seasons is reprinted, but only some Doubles. MODHAUS lists those Doubles at `reprint.mod-haus.com/artms` and `/triples`, and `hasReprint()` in `@apollo/cosmo/reprints` holds a copy.
- Of the Specials, only the ones a [grid](#grids-of-triples-and-artms) grants are reprinted, and spins mint no others.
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
- An objekt without a row is physical, of another season, or minted before the sale, so it isn't RS. The exception is one minted in the last few minutes, which nothing has judged yet and which can be either.

## idntt

idntt has its own seasons, classes and grids, and a second tier of grids that grants Unit objekts.

- A season to Autumn26 is a quarter of the year. It starts at 10:00 KST on the first day of January, April, July or October.
- A season is named after the year it starts in, and the year begins with winter: Autumn25 is followed by Winter26, and Winter26 by Spring26.
- The first season, Spring25, has only Welcome and Event objekts.

### Classes of idntt

| Class   | Numbers    | COMO                   | Notes                                                                   |
| ------- | ---------- | ---------------------- | ----------------------------------------------------------------------- |
| Welcome | 100, 200   | 2 for 200, 100 unknown | 100 is one per member, 200 one for the whole group (to Spring26)        |
| Basic   | 101 to 108 | 1                      | idntt's First class                                                     |
| Event   | 201 up     | 2                      | digital and physical; bar 402A, every physical idntt objekt is an Event |
| Special | 301, 302   | 6                      | granted by a grid                                                       |
| Unit    | 401, 402   | 12                     | 401Z is granted by two members' Special Grids, 402A is physical         |
| Motion  | 501        | 2                      | from Winter26                                                           |

- No class grants COMO monthly.

### Grids and Units of idntt

A season to Autumn26 has one edition. MODHAUS calls holding both of a member's Specials a Special Grid.

```
  member A   Basic 101-108  --grid-->  Special 301Z or 302Z
                                       both, 301Z + 302Z  = Special Grid --+
                                                                           +-->  Unit 401Z, "A x B"
  member B   Basic 101-108  --grid-->  Special 301Z or 302Z                |
                                       both, 301Z + 302Z  = Special Grid --+
```

- A Unit locks four Specials, 301Z and 302Z of each member. Two copies of one number don't make a Special Grid.
- Spins in these seasons mint 401Z too, so an account can hold a Unit with no Specials locked for it.
- Which members pair up depends on the season, and the season's Unit collections are the only list of its pairs.

| Unit collections          | Pairs                                                                      |
| ------------------------- | -------------------------------------------------------------------------- |
| Summer25 to Summer26 401Z | every member with every other: 21 for 7 members, 105 for 15, 190 for 20    |
| Summer26 402A             | one fixed partner each: 10 for 20 members                                  |
| Autumn26 401Z             | one fixed partner each: 10 for 20 members, two of them pairs 402A also has |

- From Winter26, about two in three accounts with locked Specials have one more than their Units account for, so a locked Special alone doesn't prove a Unit was made.

### Cool and Warm

Cool and Warm are idntt's seasons from 2027, starting with Cool27. These rules are from MODHAUS' season system video and its Cool27 announcement. Cool27's mints confirm the 1st edition's numbers and the COMO below, bar Premier's.

|                | To Autumn26                | Cool and Warm                                                                |
| -------------- | -------------------------- | ---------------------------------------------------------------------------- |
| Seasons a year | four                       | two: Cool from January to June, Warm from July to December                   |
| Editions       | one                        | three, starting at different times and all running to its end                |
| Basics         | 8                          | 20: 8 in the 1st and 2nd editions, 4 in the 3rd                              |
| Specials       | 2                          | 6: 2 per edition                                                             |
| Motions        | 1                          | 3                                                                            |
| Special Grid   | both Specials              | both Specials of one edition                                                 |
| Units          | 401Z, from grids and spins | 401Z, 402Z and 403Z, one per edition, from grids only; 404Z, sold on its own |
| Unit COMO      | 12                         | 4                                                                            |
| Motion COMO    | 2                          | 3                                                                            |
| Welcome COMO   | unknown for 100            | 1 for 100                                                                    |
| Premier        | none                       | granted to the top of each season's rankings, with 24 COMO                   |

- Collecting all of a member's Basics, Specials and Motions in a season grants a Welcome objekt in the next one.
- The season rankings that grant a Premier are objekts bought and grids completed (each overall and per member), COMO spent on gravity, and offline badges.
- The 1st edition is Basics 101Z to 108Z, Specials 301Z and 302Z and Motion 501Z, so it shares its numbers with a season to Autumn26. `grid.ts` has that one edition for every idntt season, and not the 2nd and 3rd.
- Cool27 404Z has one fixed partner for each of the 24 members. `grid.ts` leaves 404Z out of its Units, because no grid grants it.
- Cool27's `id6` has no name, so the `id6 x id20` Unit carries its pairing label as its only `Member` trait and shows under no member, EunChan (`id20`) included.
- `isSpinReward()` rules out Units from Cool27 on MODHAUS' word. It has to, because `pairSpins()` can't tell a bought 404Z from a reward.
- MODHAUS hasn't given the numbers of the 2nd and 3rd editions or of the Premier, nor said whether spins mint Premiers.

## COMO

`COMO` is the currency spent on gravity votes. Each artist has its own COMO token, and balances are tracked per owner and token from the COMO contract's transfers, leaving out the system addresses in `Addresses`.

An objekt's class sets how much COMO its mint grants, and the amounts differ between [tripleS and ARTMS](#classes-of-triples-and-artms) and [idntt](#classes-of-idntt). A [spin](#spin) reward grants none.

## Gravity

Gravity events are polls where users place COMO on candidates, such as the next song to release or the members of a sub-unit. A gravity contains one or more polls; multi-day "grand" gravities (e.g. Two Big WAVes) have one per day. The web implementation is in `apps/web/src/lib/server/gravity.server.ts` and `apps/web/src/lib/client/gravity/`.

### Votes and poll formats

- A vote is a `Voted` log on the gravity contract. Its candidate stays hidden until COSMO calls `reveal`.
- A `reveal` call carries a poll, a list of candidates and an offset: entry `i` is the candidate of the poll's vote at position `offset + i`, in on-chain order.
- The contract has no notion of slots or pairings: every poll is a flat candidate list, so multi-pick formats enumerate each pairing as its own candidate (`HeeJin·HaSeul`, `HeeJin·KimLip`, ...).
- A combination poll (`combination-poll`) makes two picks per vote, one per slot. The vote's COMO counts once in every slot, so each slot's column sums to the poll total.
- A unit poll (`unit-poll`) races the pairings directly. COSMO reports it in the single-poll shape plus a `memberImages` alias-to-card map, with no slot metadata, and the member roster is a separate request.
- Every combination poll so far ran on Polygon, so live reveal handling has only ever run against single polls.
- Gravities are always posted within a day or two of their start; far-future poll dates never occur.
- A poll's results are final once voting has ended and none of its votes is unrevealed, so a poll nobody voted in is final as voting ends. The page decides it in `useReveals()` and the share card in `resultsFinal()`; change them together.

### Chains

- Every chain's votes live in the indexer's `vote`, each row marked with its `chain`. Polygon polls are all finished.
- COSMO doesn't say which chain a poll ran on, so it follows from when its gravity ended (`chainAt()` in `@apollo/util`). No gravity is open across the move from Abstract to Base, so a poll's votes are all on one chain.
- Find a poll's rows by `(chain, token_id, poll_id)` (`indexedPoll()`), and keep every vote query inside one: Polygon's on-chain poll ids overlap the later chains', and `block_number` and `log_index` order votes within one chain only.
- On Abstract and Base the on-chain poll id is COSMO's poll id, so an artist's Base polls continue Abstract's numbering. On Polygon it differs (`polygonPollId()`).

### Polygon data

- A Polygon vote's `from` is the voter's address on the last chain COSMO re-minted the account's objekts on: Base, otherwise Abstract, otherwise the Polygon address.
- A Polygon vote with a null `candidate_id` was never revealed and never will be, so Polygon summaries leave those votes out. tripleS poll 59 (`Quaterfinal #1`) therefore totals 29 COMO below the on-chain result.
- Some Polygon polls in `vote` match no COSMO poll: they are MODHAUS' test polls, and nothing reads them.
- Some old banner URLs in `gravities.image` hold spaces and garbled Hangul, which is how COSMO's storage names them. Fetch them as stored; repaired, they 404.
