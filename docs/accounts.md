# Accounts

An Apollo account is a Better Auth user ([`auth.md`](auth.md)) that may link up to five COSMO accounts, proving control of each through its bio; one of them is the primary. This file covers links, a user's profiles, the addresses an account had on earlier chains, what others may see of a user, profile pictures, how staff name users, and account deletion.

## COSMO links

### Invariants

- A user links at most `MAX_COSMO_LINKS` (5) COSMO accounts, and a COSMO account belongs to at most one user. `cosmo_account.address` is unique; `user_id` has a plain index.
- A user with any link has exactly one primary. `cosmo_account_primary_idx` (`UNIQUE (user_id) WHERE is_primary`) allows at most one; the cap and "at least one" are kept by code under the user's row lock ([`locking.md`](locking.md#user-lock-strength)), because no constraint can count a user's rows.
- No check ties `is_primary` to `user_id`: every unlink clears the flag with `user_id`, every link writes it, and every read reaches it through `user_id`.
- `cosmo_account.user_id` has no foreign key to `user`. Deleting a user doesn't unlink their addresses; `purgeAccount()` does it explicitly.
- `cosmo_account` doubles as a cache of COSMO profiles: `cacheAccounts()` upserts unlinked rows from profile lookups and search results.
- A link never moves between users directly: its holder unlinks it or deletes their account, and then whoever proves control through the bio links it. Someone who lost access to the Apollo account holding their COSMO account asks staff to delete that account.
- An address held by an account banned from the app or the market stays with it, because a banned user can neither unlink it nor delete their account.
- What becomes of an address's ratings when it is unlinked or relinked is in [`trades/feedback.md`](trades/feedback.md#ratings).

### Link history

- `cosmo_link_audit` is append-only, with a row for every link and unlink. It is the only trail from a COSMO account to every Apollo account that has held it.
- Every change to `cosmo_account.user_id` appends its rows through `recordCosmoLinkChanges()` in the same transaction. A primary switch changes no `user_id` and writes none.
- `event` and `reason` are pg enums. `cosmo_link_audit_event_chk` pairs `verified` with `linked` and `account-deleted` with `unlinked`; `user-unlinked` is paired with `unlinked` only by the `CosmoLinkChange` type, because a check can't name an enum value its own migration adds.
- A new way to change a link needs a new reason: the enum value in a migration and a `CosmoLinkChange` variant.
- Admins read the history on `/admin/accounts` (`cosmo: history`).

### Verification flow

`$generateVerificationCode` checks the links only to refuse early; the checks that decide run in `linkVerifiedAccount()` after the bio check, under the caller's row lock.

```
  link wizard                  apps/web                           Redis / COSMO
  -----------                  --------                           -------------
  pick artist, search COSMO
  $generateVerificationCode -> rate limit: caller
   {cosmo userId, artistId,    refuseLinkCode():
    address}                     held by someone else -> account_linked_elsewhere
                                   (a ban is never revealed here)
                                 held by the caller   -> cosmo_already_linked
                                 five links           -> cosmo_link_limit
                               rate limit: the COSMO user id
                               storeVerification ---------------> cosmo:verify:{uid}
                  <-- code --                                     5 min TTL
  user puts code in the bio
  $verifyCosmoBio {code} ----> rate limit: caller; five links -> cosmo_link_limit
                               no stored code -> EXPIRED, mismatch -> INVALID
                               fetchUserProfile(stored COSMO user id) -> COSMO API
                               bio lacks code (any case) -> NOT_FOUND
                               linkVerifiedAccount(), one transaction:
                                 lock the caller's user row FOR NO KEY UPDATE
                                 cosmoLinkRefusal(owner)
                                   -> cosmo_account_banned | account_linked_elsewhere
                                 held by the caller, five links -> as above
                                 linkAccount(): primary when it's the first link
                                 cosmo_link_audit (linked, verified)
                                 delete the address's pins and locked objekts
                                 importObjektLists (the address's legacy lists)
                               after commit: clear the address's pin cache
                               clearVerification ---------------> DEL
  router.invalidate() <- ok -
```

- Code requests are [rate-limited](tooling.md#rate-limits) per caller and per COSMO user id. The second budget bounds one person minting codes from many Apollo accounts until one already appears in someone else's bio.
- The per-target budget is consumed only after the early refusals pass, so callers who already hold the address, are at the cap, or pick an address someone else holds never spend it. Several Apollo accounts can still exhaust an unlinked target's hour and delay its owner; one account alone can't, because its own budget is smaller.
- `$verifyCosmoBio` is limited per caller because each bio check spends a request on the dummy account's token, and it refuses a caller at the cap before spending one.
- The linked address is `profile.address` from COSMO. The client's `address` is used only for the early check in `$generateVerificationCode`.
- The profile is fetched through the dummy account's token ([`packages/cosmo/README.md`](../packages/cosmo/README.md#credentials)).
- A ban is revealed (`cosmo_account_banned`) only after the bio check, to someone who has proven control of the account. Every earlier refusal says `account_linked_elsewhere`.
- Linking waits on a concurrent insert of the same address and never raises on it; an address another user linked first refuses `account_linked_elsewhere`.
- Linking deletes any pins and locked objekts left at the address, so none written as an unlink committed passes to its next holder. Its legacy lists stay, because linking imports them.
- The client calls `router.invalidate()` after linking, because the links are root-loader data.

### The primary

The primary is the account that names the user wherever Apollo shows one name: the navbar, [staff surfaces](#staff-names), the Discord dispute alert, Trade Matches partners and the actor of a bell notification. The bell names a trade's counterparty by the account the trade pinned for them instead.

- `$setPrimaryCosmo` refuses an address the caller doesn't hold as every write does ([Reading links](#reading-links)).
- A switch changes no trade, listing, pin or lock, because each keeps the address it was made at. It writes no link history.
- List and binder routes find their row by the profile's user id and the slug, so `/@{username}/list/$slug` and `/@{username}/binder/$slug` open under any of the owner's usernames, an old primary's included.

### Unlinking

`$checkCosmoUnlink` lists what blocks an unlink for the dialog without a lock; `$unlinkCosmo` decides under the lock (`unlinkCosmo()` in `lib/server/cosmo-accounts.server.ts`).

```
  Unlink dialog            apps/web
  -------------            --------
  $checkCosmoUnlink -----> an active market ban -> cosmo_unlink_banned
   {address}               checkCosmoUnlink(): not held -> cosmo_not_held | cosmo_not_linked
                             the primary while others are linked -> cosmo_primary_unlink
                             live trades or open listings at it  -> blocked, listed
  $unlinkCosmo ----------> rate limit; the caller's list and binder entries whose
   {address}               tokens the address owns, from the indexer
         +-- unlinkCosmo(), one transaction --------------------------------------+
         | read the pending offers at the address; lock the caller and their      |
         |   counterparties FOR NO KEY UPDATE (docs/locking.md)                   |
         | an active ban                -> cosmo_unlink_banned                    |
         | checkCosmoUnlink() again     -> refused, or blocked and returned       |
         | an offer from an unlocked user -> cosmo_unlink_offer_arrived           |
         | user_id null, is_primary false; history row (unlinked, user-unlinked)  |
         | in the drain's order: the list entries read above, clearAddress()      |
         |   (pins, locked objekts, legacy lists), the binder entries, covers     |
         | last, closeOpenOffers(by: "unlink") on the address's pending offers    |
         +------------------------------------------------------------------------+
         after commit: clear the pin caches of the address and the user's other
           accounts, publish the ended offers; the client calls router.invalidate()
```

- An active ban, from the app or the market, refuses it for the reason it refuses deletion: unlinking frees the address for a fresh account.
- The primary can be unlinked only as the user's last link, so a user with links always has a primary.
- What an unlink does to the address's listings, offers and trades is in [`trades/lifecycle.md`](trades/lifecycle.md#bans-unlinking-and-account-deletion).
- The user's list and binder entries for tokens the address owns leave with it, because an entry needs one of the user's accounts to own its objekt.

### Reading links

Code asks one of three things of a user's links: which one is the primary, what they all are, or whether one of them is a given address.

| Question                  | Server                                                                                                                   | Browser                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- |
| the primary               | `getCosmoAddress()`, the user's `cosmoAccount` relation, `cosmoMiddleware`'s `context.cosmo`                             | `currentAccountQuery`'s `cosmo`         |
| every link, primary first | `getCosmoLinks()`, the user's `cosmoAccounts` relation with `linkedCosmoQuery`, `cosmoMiddleware`'s `context.cosmoLinks` | `currentAccountQuery`'s `cosmoAccounts` |
| does the user hold it     | `holdsAddress()` over the links, `heldAddress()` for the address as stored                                               | `holdsAddress()`, `useOwnsAccount()`    |

- A handler behind `cosmoMiddleware` takes the links from its context for the checks it makes outside a lock: `linkedOwners()` maps them for an indexer ownership check, and `clearOwnerPinCaches()` takes them. A write that holds the user's lock reads them again under it (`readLockedLinks()`).
- A write that acts as one of the caller's accounts takes its address from the input and checks it with `requireLinkedAddress()`, `requireLinkedAccount()` when it needs the username, or `requireHeldAddress()` over links it already read. Each refuses `cosmo_not_held` while the caller holds other links and `cosmo_not_linked` while they hold none (`unheldRefusal()`).
- A SQL join on `cosmo_account.user_id` returns a row per link. Join with `is_primary` to name a user, or on a trade's pinned address to name its party.
- Compare addresses as [`database.md`](database.md#identifiers-across-the-databases) says, since a stored address keeps its case.

## A user's profiles

Each linked account has its own profile at `/@{username}`, and every one of them shows the same user.

- Which accounts a user links is public: each profile lists them all in its COSMO popover, primary first (`linkedAccounts` from `fetchFullAccount()`).
- A viewer owns every profile of an account they link (`useOwnsAccount()`), so owner controls show on each.
- Pins and locks belong to an address. The controls on a profile act on that profile's address, which the input names and the server checks as above.
- A lock needs that account to own the objekt (`objekt_not_owned`); an unlock doesn't, so a lock a transfer left behind can always be removed.
- Binder placement and have and sale list entries take an objekt any of the user's accounts owns, because lists and binders belong to the user, as does the [profile picture](#profile-pictures).
- A change to a binder clears the pin cache of every account its owner links (`clearOwnerPinCaches()`), since any of their profiles may pin it.

## Earlier addresses

COSMO gave every account a new address each time it moved chains, and `cosmo_account` keeps the earlier ones.

| Column             | Holds                                                                 |
| ------------------ | --------------------------------------------------------------------- |
| `address`          | the account's current address, on Base                                |
| `abstract_address` | its address on Abstract, null for an account that never had one       |
| `polygon_address`  | its address on Polygon, null where it never had one or it isn't known |

- A Base address can't be computed reliably from an Abstract one: the account factory's address for the Abstract wallet's signer is wrong for some accounts. Who owns the same token id on each chain is what settles it.
- The app never writes the two earlier columns: inserts leave them null, and the upserts in `cacheAccounts()` and `linkAccount()` don't touch them.
- Every lookup matches `address` alone, so an earlier address finds nothing: a profile URL holding an Abstract address (`/@0x…`) renders as an unknown address.
- `/api/v1/user/by-addresses` and `/api/v1/user/by-address/$address` return `abstractAddress` and `polygonAddress` with the account, and nothing else reads either column.

## Public users

`PublicUser` is what other people may see of a user. It is brand-typed; build it with `toPublicUser()` (`lib/server/auth.server.ts`).

- It leaves out the email, the role, the display currency and `image`, which for a Discord sign-in is an avatar URL holding the Discord account id. Discord and X names are included only when `showSocials` is on.
- `avatar` is the R2 key of the user's [profile picture](#profile-pictures), null without one.
- The viewer's own account goes through `toCurrentUser()`, which adds the currency. The role travels separately on `GetAccount`.
- Load user rows with a relational query (`db.query.user`, or `cosmoAccounts` with `with: { user: true }`), then map each through `toPublicUser()`.
- Don't select `discord` or `twitter` in an aggregating query or CTE, and don't hand-roll a SQL mask for them. Fetch the user rows in a separate relational query after the aggregation, so the `showSocials` rule stays in `toPublicUser()`.

## Profile pictures

A user's picture is a square cropped from the front image of an objekt they own. `UserAvatar` (`components/profile/user-avatar.tsx`) draws it as a circle everywhere a user is shown, and draws the squid for a user without one.

```
  profile header                 apps/web                             indexer / R2
  --------------                 --------                             ------------
  owner clicks their avatar
  ObjektPicker: pick an objekt
  react-easy-crop: place circle
  $setProfileImage ----------->  cosmoMiddleware, avatar:<user> limit
   {tokenId, crop}               one of the caller's accounts ----->  objekt + collection
                                   owns it? no -> objekt_not_owned
                                 front image, full size <-----------  front mirror, original.webp
                                   (COSMO's copy when unmirrored)
                                 renderUserAvatar: crop, 256 px WebP
                                 write ---------------------------->  user-avatars/<uuid>.webp
                                 replaceAvatar: lock the user row,
                                   set user.avatar
                                 delete the key it replaced ------->  R2
  invalidate both account
  queries, router.invalidate()
```

- `user.avatar` holds the R2 key, and `userAvatarUrl()` (`@apollo/image`) joins it to `VITE_CDN_URL`.
- The client sends only the token id and where the circle sits, as fractions of the image (`AvatarCrop`). The server crops its own copy, so a client can't supply the picture, and the fractions hold although the cropper shows a smaller rendition than the server crops.
- Only `$setProfileImage` and `$removeProfileImage` (`lib/functions/avatar.ts`) write the column ([`auth.md`](auth.md#client-written-user-fields)).
- A picture outlives the objekt it came from. Transferring the objekt changes nothing.
- A payload cached before a change can still name the old key, whose object is gone. `UserAvatar` falls back to the squid when a picture fails to load.
- A surface that knows only a COSMO address (serials, transfers, gravity's top users, user search) gets the picture from `fetchKnownAddresses()`, which reads it off the user who linked the address.
- The render and the key layout are in [`packages/image/README.md`](../packages/image/README.md#profile-pictures).

## Staff names

- Staff surfaces name a user by their [primary](#the-primary) COSMO username, their public identity, through `staffUser()` (`lib/server/staff-users.server.ts`). A user without a link falls back to their Apollo username.
- apps/chat names a staff message's sender the same way in its own store query, joining only the primary link, because it can't import the web app's server code.
- `StaffUserName` tags an Apollo name "No COSMO", because the two namespaces can overlap. Text-only places use `staffUserText()`, which puts `@` before COSMO names.
- Where a user's current COSMO account may not be the one a row describes, such as the link history, staff see `apolloUsername()` instead.
- `staffUser(null)` is a deleted user, shown as "Deleted user". Pages built from COSMO and chain data keep showing the COSMO username, which belongs to the COSMO account.

## Account deletion

`$deleteAccount` (`lib/functions/account.ts`) is the only way to delete an account; Better Auth's `deleteUser` isn't enabled.

```
  Delete dialog                      apps/web
  -------------                      --------
  $checkAccountDeletion -------->  market ban active       -> account_deletion_banned
                                   blockers (live trades)  -> blocked, listed
                                   deliverable email       -> "send-email"
                                   session < 10 min old    -> "delete"
                                   otherwise               -> "sign-in-again"

  "send-email"
  $requestAccountDeletion ------>  3 per hour; market ban and blockers again
                                   new token (24 h), the user's older tokens deleted
                                   email /auth/delete-account?token=...
  page button POSTs the token --+  (opening the link alone deletes nothing)
  "delete": fresh-session proof +
                                v
           +-- deleteAccount(), one transaction ------------------------------+
           | lock the user row FOR UPDATE                                     |
           | ban active?           -> account_deletion_banned                 |
           | blockers?             -> blocked, token kept                     |
           | proof fits the step?  consume the token                          |
           | purgeAccount: lock the links in id order, unlink each with a     |
           |   history row; in the drain's order, the user's list entries,    |
           |   clearAddress() per address (pins, locked objekts, legacy       |
           |   lists), their binder entries; closeOpenOffers(by: "deletion"), |
           |   delete verification rows, delete the user row (foreign keys    |
           |   cascade or set null)                                           |
           +------------------------------------------------------------------+
           after commit: clear each address's pin cache and the link code,
             delete the profile picture from R2, disconnect
```

- A deletion proof (`DeletionProof`) is either the token from the emailed link or, only for an account without a deliverable email ([`auth.md`](auth.md#social-sign-in-can-change-the-email)), a session created less than 10 minutes ago.
- Freshness counts from `session.created_at`, so refreshing a session doesn't renew it.
- The emailed link opens a page that deletes only when its button POSTs the token, so mail link scanners and restored tabs can't delete an account.
- A user banned from the app or the market can't delete their account, because deleting frees their COSMO addresses for a fresh account. The check that decides runs under the row lock, which a ban waits on, so a ban that lands after the email went out still refuses.
- A market-banned user is refused as soon as they open the Delete or Unlink dialog, before their live trades are listed, because finishing those wouldn't let them through. A fully banned user has no session to open it with.
- A live trade at any of the user's addresses blocks the deletion, since `liveTradesBlocker()` matches by user id. What a deletion does to listings, offers and trades is in [`trades/lifecycle.md`](trades/lifecycle.md#bans-unlinking-and-account-deletion).
- Ratings outlive both parties, because `trade_feedback.from_user_id` and `to_user_id` are `SET NULL` ([`trades/feedback.md`](trades/feedback.md#ratings)).
- `/api/og/profile/*` responses carry 24-hour cache headers, so a card showing the deleted user's pins can outlive the deletion until they expire.

### Foreign keys to user

- Every foreign key to `user.id` is `ON DELETE CASCADE` or `SET NULL`, so the delete can't fail on a leftover reference.
- A new table that references a user picks one of those. If its rows must outlive the user, it keeps a plain id with no foreign key ([`database.md`](database.md)).

### Adding a blocker

1. Append a check to `blockerChecks` in `lib/server/account-deletion.server.ts`. Checks run in order and can share the caller's transaction.
2. Turn `DeletionBlocker` in `lib/universal/account-deletion.ts` into a union on `kind` (it is `LiveTradesBlocker` alone) and add the new variant, then fix `deletionBlockerCount()` and the dialog rows the type checker points at.

Blocked results are returned, not thrown, so the UI can list every blocker.
