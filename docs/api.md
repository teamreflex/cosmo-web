# Public API

The key-protected HTTP API under `/api/v1`, written for the people who call it.

## Basics

- The base URL is `https://apollo.cafe/api/v1`, and every path below is relative to it.
- Every response body is JSON.
- A response can gain fields at any time. Within `v1` a field is never removed, renamed or given a new meaning.

## Authentication

Every request needs an API key, which Apollo staff issue.

- Send the key in the `Authorization` header as `Bearer <key>`, or on its own in an `x-api-key` header.
- A request without a valid key gets `401` and `{ "error": "invalid authorization" }`.

```bash
curl -H "Authorization: Bearer $APOLLO_KEY" "https://apollo.cafe/api/v1/collection/atom01-seoyeon-101z"
```

```bash
curl -H "x-api-key: $APOLLO_KEY" "https://apollo.cafe/api/v1/collection/atom01-seoyeon-101z"
```

## Conventions

| Value                       | Format                                                                                  |
| --------------------------- | --------------------------------------------------------------------------------------- |
| `artist`                    | `tripleS`, `artms` or `idntt`, in any casing                                            |
| `member`, `season`, `class` | exactly as COSMO writes them: `SeoYeon`, `Atom01`, `First`                              |
| `collectionNo`              | any casing; `101z` is read as `101Z`                                                    |
| `user`, `user1`, `user2`    | a COSMO nickname in any casing, or a wallet address; only accounts Apollo knows resolve |
| Timestamps in responses     | ISO 8601, UTC                                                                           |
| Prices                      | US dollars                                                                              |

## Errors

| Status | Body                                                                               | When                                                              |
| ------ | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `401`  | `{ "error": "invalid authorization" }`                                             | the key is missing or invalid                                     |
| `404`  | `{ "error": "collection not found" }`, or the same with `user`, `user1` or `user2` | nothing matches                                                   |
| `404`  | `{ "error": "not found" }`                                                         | no endpoint has this path                                         |
| `405`  | `{ "error": "method not allowed" }`                                                | the endpoint takes another method, which the `Allow` header names |
| `422`  | `{ "error": "validation error", "details": [...] }`                                | a parameter is missing or malformed; `details` lists each problem |

## Collections

### `GET /collection/$slug`

One collection with its images, copy counts, event and listing prices.

| Parameter | In   | Required | Description                                                        |
| --------- | ---- | -------- | ------------------------------------------------------------------ |
| `slug`    | path | yes      | the collection's slug in any casing, such as `atom01-seoyeon-101z` |

```ts
type Response = {
  id: string;
  slug: string;
  // COSMO's own id for the collection, such as "Atom01 SeoYeon 101Z"
  collectionId: string;
  // the artist's id in lowercase: "triples", "artms" or "idntt"
  artist: string;
  // the artist's display name, such as "tripleS"
  artistName: string;
  member: string;
  // every member the collection names; a unit collection's `member` is its pairing label
  members: string[];
  season: string;
  class: string;
  collectionNo: string;
  onOffline: "online" | "offline";
  // COSMO's source URLs; `backImage` is "" for a collection without one
  frontImage: string;
  backImage: string;
  // the version of each image on Apollo's CDN, null until it is mirrored
  frontImageVersion: string | null;
  backImageVersion: string | null;
  backgroundColor: string;
  textColor: string;
  accentColor: string;
  bandImageUrl: string | null;
  frontMedia: string | null;
  hasAudio: boolean;
  // when the collection's first objekt was minted
  createdAt: string;
  comoAmount: number;
  // true once the collection can no longer be obtained
  unobtainable: boolean;
  // true when the collection has a Reprint Series version
  hasReprint: boolean;
  images: {
    // full size, then 1200, 600 and 300 pixels wide
    front: { original: string; grid: string; thumbnail: string; xs: string };
    // full size only, null for a collection without a back image
    back: string | null;
  };
  copies: { total: number; inSpin: number; transferable: number };
  lastTransferAt: string | null;
  data?: {
    id: number;
    // the collection's slug
    collectionId: string;
    description: string | null;
    event: {
      id: string;
      slug: string;
      name: string;
      eventType: string;
      twitterUrl: string | null;
      description: string | null;
      era: {
        id: string;
        slug: string;
        name: string;
        spotifyAlbumArt: string | null;
        imageUrl: string | null;
      };
    } | null;
  };
  priceStats: {
    minPriceUsd: number;
    medianPriceUsd: number;
    maxPriceUsd: number;
    listingCount: number;
    updatedAt: string;
  } | null;
};
```

- `images` URLs point at Apollo's CDN once an image is mirrored, and at COSMO's until then.
- `copies.total` is every copy minted, `inSpin` the ones the spin account holds, and `transferable` the transferable ones outside it.
- `hasReprint` says the collection was reprinted, not that anyone holds a reprint; `variant` in [`GET /user/objekts`](#get-userobjekts) marks the copies.
- `lastTransferAt` is the latest transfer of any copy, mints and spins included. It is cached for 15 minutes, so it can miss a transfer newer than that.
- `data` is absent when Apollo has no description or event for the collection.
- `priceStats` comes from Apollo's marketplace listings and is recomputed every four hours. It is `null` when nobody lists the collection.

### `GET /collection-copies`

How the copies of one collection number are split between an artist's members.

| Parameter      | In    | Required | Description                   |
| -------------- | ----- | -------- | ----------------------------- |
| `artist`       | query | yes      | the artist                    |
| `season`       | query | yes      | the season, such as `Atom01`  |
| `collectionNo` | query | yes      | the collection number, `101Z` |

```ts
type Response = {
  season: string;
  collectionNo: string;
  class: string;
  // the members' copies added up
  totalSupply: number;
  members: {
    name: string;
    // the member's colour as hex, "#000000" when Apollo has none
    color: string;
    copies: number;
    // the member's share of `totalSupply`, to two decimals
    percentage: number;
  }[];
};
```

- Every count leaves out copies the spin account holds.
- Members with no copies are left out, and the list is sorted by `copies`, highest first.

## Users

### `GET /user/search`

COSMO accounts whose nickname matches a query.

| Parameter | In    | Required | Description              |
| --------- | ----- | -------- | ------------------------ |
| `query`   | query | yes      | the nickname to look for |

```ts
type Response = {
  hasNext: boolean;
  nextStartAfter: string | null;
  results: {
    id: number;
    nickname: string;
    profileImageUrl: string;
    address: string;
    userProfiles: {
      artistId: string;
      artistName: string;
      image: { original: string; thumbnail: string };
    }[];
  }[];
};
```

- Only the first page of matches is returned; `hasNext` says whether COSMO has more.
- While COSMO's search is unavailable, the results are up to 100 accounts Apollo already knows whose nickname starts with `query`, and a `query` of one character finds nothing. They have the same fields with less in them:
  - `id` is `0` for an account whose COSMO id Apollo doesn't know, which is most of them, so identify an account by its `address`.
  - `profileImageUrl` is `""` and `userProfiles` is empty.
  - `hasNext` is always `false`, even when more accounts match.

### `POST /user/by-addresses`

The COSMO accounts behind a list of wallet addresses.

| Parameter   | In   | Required | Description                                                     |
| ----------- | ---- | -------- | --------------------------------------------------------------- |
| `addresses` | body | yes      | a JSON array of 1 to 250 addresses, each `0x` and 40 hex digits |

```ts
type Response = {
  accounts: {
    username: string;
    address: string;
    polygonAddress: string | null;
    abstractAddress: string | null;
  }[];
};
```

- The request body is a JSON object: `{ "addresses": ["0x…"] }`.
- An address Apollo doesn't know is left out of `accounts`.
- A list that breaks those limits returns `422`, and so does a body that isn't JSON.
- `polygonAddress` and `abstractAddress` are the account's addresses on the chains COSMO ran on before.

### `GET /user/by-address/$address`

An address's account, COMO calendar and objekt counts in one response.

| Parameter | In    | Required | Description                                                                                                                               |
| --------- | ----- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `address` | path  | yes      | a wallet address, `0x` and 40 hex digits                                                                                                  |
| `now`     | query | no       | the moment the calendar is built for, as a unix timestamp in seconds or milliseconds, up to the year 9999; the current time when left out |
| `tz`      | query | no       | an IANA timezone such as `Asia/Seoul`; `UTC` when left out                                                                                |

```ts
type Response = {
  // absent when Apollo doesn't know the address
  account?: {
    username: string;
    address: string;
    polygonAddress: string | null;
  };
  // the body of GET /user/by-address/$address/como
  calendar: Calendar;
  // the body of GET /user/by-address/$address/stats
  stats: ArtistStats[];
};
```

### `GET /user/by-address/$address/como`

The COMO an address receives on each day of a month.

| Parameter | In    | Required | Description                                                                                                                        |
| --------- | ----- | -------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `address` | path  | yes      | a wallet address, `0x` and 40 hex digits                                                                                           |
| `now`     | query | no       | a moment in the month to show, as a unix timestamp in seconds or milliseconds, up to the year 9999; the current time when left out |
| `tz`      | query | no       | an IANA timezone such as `Asia/Seoul`; `UTC` when left out                                                                         |

```ts
type Calendar = {
  // the day of the month, 1 to 31
  [day: number]: {
    // the artist's id in lowercase
    [artistId: string]: {
      // COMO that drops on this day
      count: number;
      // COMO moved to the month's last day because its own day doesn't exist in this month
      carried: number;
    };
  };
};
```

- Only days with a drop appear.
- idntt is left out of the calendar.

### `GET /user/by-address/$address/stats`

How many objekts an address owns, per artist and broken down three ways.

| Parameter | In   | Required | Description                              |
| --------- | ---- | -------- | ---------------------------------------- |
| `address` | path | yes      | a wallet address, `0x` and 40 hex digits |

```ts
type ArtistStats = {
  // the artist's id in lowercase
  artistName: string;
  seasons: { name: string; count: number }[];
  members: { name: string; count: number }[];
  classes: { name: string; count: number }[];
};

type Response = ArtistStats[];
```

- An address with no objekts returns an empty array.

### `GET /user/objekts`

Every objekt of one artist that a user owns.

| Parameter | In    | Required | Description                                                    |
| --------- | ----- | -------- | -------------------------------------------------------------- |
| `artist`  | query | yes      | the artist                                                     |
| `user`    | query | yes      | the user                                                       |
| `member`  | query | no       | only this member's objekts; `All` or left out for every member |

```ts
type UserObjekt = {
  member: string;
  season: string;
  collectionNo: string;
  class: string;
  // the collection's slug, as GET /collection/$slug takes it
  slug: string;
  // the front image 600 pixels wide
  frontImage: string;
  tokenId: string;
  serial: number;
  transferable: boolean;
  // "REPRINT" for a Reprint Series copy, null for one not known to be
  variant: "REPRINT" | null;
};

type Response = {
  nickname: string;
  objekts: UserObjekt[];
};
```

- A Unit collection matches `member` for each member it names, so `member=Xinyu` includes objekts whose own `member` is the pairing label `S7 X S15`. The label itself matches too.
- The list is ordered by member, season, collection number and serial.
- `frontImage` points at Apollo's CDN once the image is mirrored, and at COSMO's until then.
- `variant` is worked out from how the objekt was obtained, a few minutes after its mint. Until then a reprint reads `null`, as an original does.
- It is not paged, so a very large account returns tens of megabytes.

### `GET /user/compare`

Two users' objekts of one artist side by side.

| Parameter | In    | Required | Description                                                    |
| --------- | ----- | -------- | -------------------------------------------------------------- |
| `artist`  | query | yes      | the artist                                                     |
| `user1`   | query | yes      | the first user                                                 |
| `user2`   | query | yes      | the second user                                                |
| `member`  | query | no       | only this member's objekts; `All` or left out for every member |

```ts
type Response = {
  user1: { nickname: string; objekts: UserObjekt[] };
  user2: { nickname: string; objekts: UserObjekt[] };
};
```

- `user1` lists every objekt; `user2` lists only transferable ones.
- `member` matches Unit collections as it does in [`GET /user/objekts`](#get-userobjekts).
- A user that doesn't resolve returns `404` with `user1 not found` or `user2 not found`.

### `GET /user/progress`

The collections of one member that a user owns, beside that member's catalog.

| Parameter | In    | Required | Description                                                         |
| --------- | ----- | -------- | ------------------------------------------------------------------- |
| `artist`  | query | yes      | the artist                                                          |
| `user`    | query | yes      | the user                                                            |
| `member`  | query | yes      | the member                                                          |
| `season`  | query | no       | only this season                                                    |
| `class`   | query | no       | only this class; left out, the Welcome and Zero classes are skipped |

```ts
type Response = {
  // the catalog entries the user holds at least one copy of
  owned: { season: string; collectionNo: string }[];
  catalog: {
    season: string;
    collectionNo: string;
    class: string;
    // true once the collection can no longer be obtained
    unobtainable: boolean;
  }[];
};
```

- A Unit collection counts only under its pairing label, such as `S7 X S15`, and never under the members it names.

### `GET /user/profile`

A summary of one user's objekts and activity for one artist.

| Parameter | In    | Required | Description |
| --------- | ----- | -------- | ----------- |
| `artist`  | query | yes      | the artist  |
| `user`    | query | yes      | the user    |

```ts
type Response = {
  nickname: string;
  // the user's Apollo profile picture, null without one
  profileImageUrl: string | null;
  totalObjekts: number;
  transferableObjekts: number;
  comoBalance: string;
  // when the objekt the user has held longest arrived, null with no objekts
  collectingSince: string | null;
  // objekts per class, without the Welcome and Zero classes
  classCounts: Record<string, number>;
  seasonCounts: Record<string, number>;
  memberCounts: Record<string, number>;
  // the member the user owns most objekts of
  favMember: string | null;
  // the share of that member's obtainable collections the user owns, as a percentage
  favMemberCompletionPct: number | null;
  activity: {
    // objekts sent to other wallets, without spins
    totalSent: number;
    sent30d: number;
    objektsMinted: number;
    // objekts received from other wallets in the last 30 days
    received30d: number;
    // objekts sent to the spin account, and how many of those were Special class
    spinCount: number;
    spinScoCount: number;
  };
  highlights: {
    label: "last" | "low-serial" | "first" | "most";
    member: string;
    season: string;
    collectionNo: string;
    serial: number;
    frontImage: string;
    // "#12" for low-serial, "×5" for most, null otherwise
    sub: string | null;
  }[];
};
```

- Every figure counts the given artist only.
- `highlights` holds the objekt received last, the lowest serial, the objekt held longest, and the collection with the most copies. `most` only appears with two or more copies.
- A profile is cached for 15 minutes.

## Transfers

### `GET /transfers`

A paged feed of an artist's transfers, oldest first.

| Parameter | In    | Required | Description                                                                        |
| --------- | ----- | -------- | ---------------------------------------------------------------------------------- |
| `artist`  | query | yes      | the artist                                                                         |
| `since`   | query | no       | leaves out earlier transfers; a full ISO 8601 timestamp ending in `Z` or an offset |
| `cursor`  | query | no       | the `nextCursor` of the previous page                                              |

```ts
type Response = {
  transfers: {
    // Apollo's own id for the transfer
    id: string;
    timestamp: string;
    tokenId: string;
    // a mint comes from the zero address
    from: string;
    to: string;
    // COSMO's own id for the collection, such as "Atom01 SeoYeon 101Z"
    collectionId: string;
    collectionSlug: string;
  }[];
  nextCursor: string | null;
};
```

- A page holds up to 1,000 transfers. Send its `nextCursor` back as `cursor` to read on.
- Fewer than 1,000 transfers means the feed is caught up. An empty page returns the cursor it was sent, so keep polling with that.
- `nextCursor` is `null` only when no cursor was sent and there was nothing to return.
- The feed runs about two minutes behind the chain, so a page never changes once it has been served.
- Treat the cursor as opaque.
