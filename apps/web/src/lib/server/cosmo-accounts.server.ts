import { cosmoLinkRefusal, isBanActive } from "@apollo/auth/guard";
import type { CosmoLinkOwner, CosmoLinkRefusal } from "@apollo/auth/guard";
import { CosmoApiError, CosmoDecodeError } from "@apollo/cosmo/errors";
import { runCosmo } from "@apollo/cosmo/runtime";
import { fetchByNickname } from "@apollo/cosmo/server/user";
import type { CosmoSearchResult } from "@apollo/cosmo/types/user";
import { objekts } from "@apollo/database/indexer/schema";
import {
  binderEntries,
  binders,
  cosmoAccounts,
  cosmoLinkAudit,
  lists,
  lockedObjekts,
  objektListEntries,
  objektLists,
  pins,
  tradeOffers,
} from "@apollo/database/web/schema";
import type { CosmoAccount } from "@apollo/database/web/types";
import { addr, isAddress, isEqual } from "@apollo/util";
import { and, eq, inArray, isNotNull, isNull, like, sql } from "drizzle-orm";
import {
  type CosmoLink,
  type FullAccount,
  holdsAddress,
  type LinkedCosmo,
  MAX_COSMO_LINKS,
  type PublicCosmo,
  type UnlinkBlocker,
  type UnlinkCheck,
} from "../universal/cosmo-accounts";
import type { AccountErrorCode } from "../universal/errors/accounts";
import { ExpectedError } from "../universal/errors/expected";
import { publicUserColumns, toPublicUser } from "./auth.server";
import { db, type DbOrTx, type WebTx } from "./db";
import { indexer } from "./db/indexer";
import { importObjektLists } from "./objekts/lists.server";
import {
  addressParty,
  closeOpenOffers,
  liveTradesBlocker,
} from "./trades.server";
import { heldLink, unheldRefusal } from "./trades/poster.server";
import { lockParties } from "./trades/trade.server";
import { prefixPattern } from "./util.server";

/**
 * The one place to read a user's primary COSMO address. The address keeps its
 * stored case, so compare it against indexer rows with isEqual() or addr().
 */
export async function getCosmoAddress(
  executor: DbOrTx,
  userId: string,
): Promise<CosmoLink> {
  const cosmo = await executor.query.cosmoAccounts.findFirst({
    where: { userId, isPrimary: true },
    columns: { address: true, username: true },
  });

  return cosmo ? { kind: "linked", ...cosmo } : { kind: "none" };
}

/**
 * The columns and order of a user's links: primary first, then by link age.
 */
export const linkedCosmoQuery = {
  columns: { address: true, username: true, isPrimary: true },
  orderBy: { isPrimary: "desc", id: "asc" },
} as const;

/**
 * Every COSMO account a user links, primary first. Use it to ask whether the
 * user holds an address; getCosmoAddress() names them.
 */
export async function getCosmoLinks(
  executor: DbOrTx,
  userId: string,
): Promise<LinkedCosmo[]> {
  return await executor.query.cosmoAccounts.findMany({
    where: { userId },
    ...linkedCosmoQuery,
  });
}

/**
 * The addresses of a user's links, lowercased as the indexer stores an
 * objekt's owner, to ask whether they own one at any of their accounts.
 */
export function linkedOwners(links: readonly { address: string }[]) {
  return links.map((link) => addr(link.address));
}

/**
 * The one of the user's `links` holding the address an input names,
 * refusing as unheldRefusal() says when none does.
 */
function requireHeldLink<T extends { address: string }>(
  links: readonly T[],
  address: string,
) {
  const held = heldLink(links, address);
  if (held === undefined) {
    throw new ExpectedError(unheldRefusal(links));
  }
  return held;
}

/**
 * An address an input names as stored, when one of the user's `links` holds
 * it, refusing as requireHeldLink() does when none does.
 */
export function requireHeldAddress(
  links: readonly { address: string }[],
  address: string,
) {
  return requireHeldLink(links, address).address;
}

/**
 * The user's link holding the address an input names, refusing
 * `cosmo_not_held`, or `cosmo_not_linked` without any link, when they don't
 * hold it. For writes that also need the account's username, as clearing
 * its pin cache does.
 */
export async function requireLinkedAccount(
  executor: DbOrTx,
  userId: string,
  address: string,
) {
  return requireHeldLink(await getCosmoLinks(executor, userId), address);
}

/**
 * The address an input names as the user's link stores it, refusing as
 * requireLinkedAccount() does. Every write that acts as a chosen account
 * checks its address with it.
 */
export async function requireLinkedAddress(
  executor: DbOrTx,
  userId: string,
  address: string,
) {
  return (await requireLinkedAccount(executor, userId, address)).address;
}

/**
 * Fetch a full account from the database.
 * This includes the user and every account they link, locked objekts and pins.
 */
export async function fetchFullAccount(
  identifier: string,
  signal?: AbortSignal,
): Promise<FullAccount | undefined> {
  const identifierIsAddress = isAddress(identifier);

  // check db for a profile
  const column = identifierIsAddress ? "address" : "username";
  const result = await db.query.cosmoAccounts.findFirst({
    where: { [column]: decodeURIComponent(identifier) },
    columns: { username: true, address: true },
    with: {
      user: {
        columns: publicUserColumns,
        with: { cosmoAccounts: linkedCosmoQuery },
      },
      // the token id alone is read from address_token_idx, without visiting the table
      lockedObjekts: { columns: { tokenId: true } },
      pins: { columns: { tokenId: true } },
    },
  });

  // found a cosmo account
  if (result) {
    const { user, ...cosmoResult } = result;
    const { lockedObjekts, pins, ...cosmo } = cosmoResult;

    return {
      cosmo: toPublicCosmo(cosmo),
      user: toPublicUser(user ?? undefined),
      linkedAccounts: user?.cosmoAccounts ?? [],
      lockedObjekts: lockedObjekts.map((o) => o.tokenId),
      pins: pins.map((p) => p.tokenId).filter((id) => id !== null),
    };
  }

  // if no cosmo account and it's an address, make a fake one
  if (identifierIsAddress) {
    return {
      cosmo: {
        ...toPublicCosmo({
          username: identifier.substring(0, 6),
          address: identifier,
        }),
        isAddress: true,
      } satisfies PublicCosmo,
      user: undefined,
      linkedAccounts: [],
      lockedObjekts: [],
      pins: [],
    };
  }

  // attempt to fetch from cosmo
  try {
    const user = await runCosmo(fetchByNickname(identifier), signal);

    // cache & upsert profile
    await cacheAccounts([
      {
        address: user.address,
        username: user.nickname,
        polygonAddress: null,
        abstractAddress: null,
      },
    ]);

    return await fetchFullAccount(user.nickname, signal);
  } catch (err) {
    // a decode failure means COSMO changed their response shape, not a missing user
    if (err instanceof CosmoDecodeError) throw err;

    if (err instanceof CosmoApiError && err.status !== 404) {
      console.error(`[fetchFullAccount] ${err.status} from COSMO`, err);
    }

    // couldn't find any user
    return undefined;
  }
}

/**
 * A change to which user a COSMO account is linked to, as the link history
 * records it.
 */
export type CosmoLinkChange = { cosmoAccountId: number; userId: string } & (
  | { event: "linked"; reason: "verified" }
  | { event: "unlinked"; reason: "account-deleted" }
  | { event: "unlinked"; reason: "user-unlinked" }
);

/**
 * Append to the link history, in the transaction that changes the link.
 */
export async function recordCosmoLinkChanges(
  tx: WebTx,
  changes: [CosmoLinkChange, ...CosmoLinkChange[]],
) {
  await tx.insert(cosmoLinkAudit).values(changes);
}

/**
 * Make sure a COSMO account has a row, link it to a user, record the link
 * and clear any pins and locks left at the address. Used when verifying
 * ownership of a COSMO account. The link only takes an unlinked row, and
 * writes `is_primary` explicitly, because an unlinked row can keep a stale
 * flag from an older build's deletion.
 */
export async function linkAccount(
  tx: WebTx,
  account: Omit<CosmoAccount, "id" | "userId"> & { userId: string },
) {
  // no conflict target: every unique index arbitrates, so a row another insert is adding at the same time is waited for, not raised on
  await tx
    .insert(cosmoAccounts)
    .values({
      address: account.address,
      username: account.username,
      cosmoId: account.cosmoId,
      polygonAddress: account.polygonAddress,
    })
    .onConflictDoNothing();
  const [result] = await tx
    .update(cosmoAccounts)
    .set({
      username: account.username,
      cosmoId: account.cosmoId,
      userId: account.userId,
      isPrimary: account.isPrimary,
    })
    .where(
      and(
        eq(cosmoAccounts.address, account.address),
        isNull(cosmoAccounts.userId),
      ),
    )
    .returning();

  if (!result) {
    // taken since the owner check, by another user verifying it at the same time
    throw new ExpectedError("account_linked_elsewhere");
  }

  await recordCosmoLinkChanges(tx, [
    {
      cosmoAccountId: result.id,
      userId: account.userId,
      event: "linked",
      reason: "verified",
    },
  ]);
  // its legacy lists stay, since linking imports them
  await clearPinsAndLocks(tx, result.address);

  return result;
}

/**
 * The owner columns `cosmoLinkRefusal` reads.
 */
const linkOwnerColumns = {
  id: true,
  banned: true,
  banExpires: true,
} satisfies Record<keyof CosmoLinkOwner, true>;

const linkRefusalErrors = {
  "linked-elsewhere": "account_linked_elsewhere",
  banned: "cosmo_account_banned",
} satisfies Record<CosmoLinkRefusal, AccountErrorCode>;

/**
 * Why the caller can't link the address on top of the links they hold: they
 * hold it already, or they're at the cap. Null when they may.
 */
function linkLimitRefusal(
  links: readonly Pick<LinkedCosmo, "address">[],
  address: string,
): AccountErrorCode | null {
  if (holdsAddress(links, address)) {
    return "cosmo_already_linked";
  }
  return links.length >= MAX_COSMO_LINKS ? "cosmo_link_limit" : null;
}

/**
 * The early refusals of a link code request: the address is linked to someone
 * else, which never reveals a ban, the caller holds it already, or they're at
 * the cap. The checks under the lock in linkVerifiedAccount() decide.
 */
export async function refuseLinkCode(userId: string, address: string) {
  // the caller's own links and the picked address's link, in one read
  const accounts = await db.query.cosmoAccounts.findMany({
    where: { OR: [{ userId }, { address }] },
    columns: { userId: true, address: true },
    with: { user: { columns: linkOwnerColumns } },
  });

  // the wizard sends the address in COSMO's mixed case; stored ones are lowercase
  const owner = accounts.find((account) => isEqual(account.address, address));
  const refusal = cosmoLinkRefusal({
    callerId: userId,
    owner: owner?.user ?? null,
    now: new Date(),
  });
  // a ban is only revealed after the bio check
  if (refusal !== null) {
    throw new ExpectedError("account_linked_elsewhere");
  }

  const limit = linkLimitRefusal(
    accounts.filter((account) => account.userId === userId),
    address,
  );
  if (limit !== null) {
    throw new ExpectedError(limit);
  }
}

/**
 * Link a COSMO account to a user who has proven they control it through its
 * bio, and copy the address's legacy lists onto them. Having proven control,
 * the user may learn that the address belongs to a banned user. The caller's
 * row is locked `FOR NO KEY UPDATE`, so their links, unlinks and primary
 * switches run one at a time and the cap and the one primary hold. Returns
 * the link, whose pin cache the caller clears after commit.
 */
export async function linkVerifiedAccount(
  userId: string,
  account: Pick<CosmoAccount, "address" | "username" | "cosmoId">,
) {
  return await db.transaction(async (tx) => {
    const [caller] = await lockParties(tx, [userId], "no key update");
    if (!caller) {
      throw new ExpectedError("not_signed_in");
    }

    const owner = await tx.query.cosmoAccounts.findFirst({
      where: { address: account.address },
      columns: {},
      with: { user: { columns: linkOwnerColumns } },
    });
    const refusal = cosmoLinkRefusal({
      callerId: userId,
      owner: owner?.user ?? null,
      now: new Date(),
    });
    if (refusal !== null) {
      throw new ExpectedError(linkRefusalErrors[refusal]);
    }

    const links = await getCosmoLinks(tx, userId);
    const limit = linkLimitRefusal(links, account.address);
    if (limit !== null) {
      throw new ExpectedError(limit);
    }

    const linked = await linkAccount(tx, {
      ...account,
      userId,
      polygonAddress: null,
      isPrimary: links.length === 0,
      abstractAddress: null,
    });

    await importObjektLists(tx, userId, linked.address);
    return linked;
  });
}

/**
 * Delete the pins and locked objekts kept at an address. Linking runs it too,
 * so a pin or lock written in the instant an unlink committed never passes
 * to the address's next holder.
 */
async function clearPinsAndLocks(tx: WebTx, address: string) {
  await tx.delete(pins).where(eq(pins.address, address));
  await tx.delete(lockedObjekts).where(eq(lockedObjekts.address, address));
}

/**
 * Delete what an address keeps outside its link: its pins, locked objekts and
 * legacy lists. Account deletion and unlinking run it in the transaction
 * that unlinks the address, and clear its pin cache after commit.
 */
export async function clearAddress(tx: WebTx, address: string) {
  await clearPinsAndLocks(tx, address);
  await tx.delete(lists).where(eq(lists.userAddress, address));
}

/**
 * Whether the user may unlink the address right now, refusing an address they
 * don't hold and a primary while they hold others, then listing the live
 * trades and open listings pinned to it. Returns the link as stored, with its
 * row id.
 */
export async function checkCosmoUnlink(
  executor: DbOrTx,
  userId: string,
  address: string,
): Promise<{ link: LinkedCosmo & { id: number }; check: UnlinkCheck }> {
  const links = await executor.query.cosmoAccounts.findMany({
    where: { userId },
    ...linkedCosmoQuery,
    columns: { id: true, ...linkedCosmoQuery.columns },
  });
  const link = requireHeldLink(links, address);
  if (link.isPrimary && links.length > 1) {
    throw new ExpectedError("cosmo_primary_unlink");
  }

  const trades = await liveTradesBlocker(executor, userId, link.address);
  const listings = await executor.$count(
    tradeOffers,
    and(
      eq(tradeOffers.fromUserId, userId),
      eq(tradeOffers.fromAddress, link.address),
      eq(tradeOffers.kind, "listing"),
      eq(tradeOffers.status, "open"),
    ),
  );
  const [first, ...rest] = [
    ...(trades === null ? [] : [trades]),
    ...(listings > 0
      ? [{ kind: "open-listings", count: listings } satisfies UnlinkBlocker]
      : []),
  ];
  return {
    link,
    check:
      first === undefined
        ? { status: "allowed" }
        : { status: "blocked", blockers: [first, ...rest] },
  };
}

/**
 * The tokens in the user's token-keyed list entries and binder entries that
 * the address owns, which leave those lists and binders with the address.
 * Read from the indexer before the unlink's transaction, as indexer text ids.
 */
async function entryTokensAt(userId: string, address: string) {
  const listed = await db
    .select({ tokenId: objektListEntries.tokenId })
    .from(objektListEntries)
    .innerJoin(objektLists, eq(objektListEntries.objektListId, objektLists.id))
    .where(
      and(eq(objektLists.userId, userId), isNotNull(objektListEntries.tokenId)),
    );
  const placed = await db
    .select({ tokenId: binderEntries.tokenId })
    .from(binderEntries)
    .innerJoin(binders, eq(binderEntries.binderId, binders.id))
    .where(eq(binders.userId, userId));
  const tokenIds = new Set([
    ...listed.flatMap((entry) => entry.tokenId ?? []),
    ...placed.map((entry) => String(entry.tokenId)),
  ]);
  if (tokenIds.size === 0) {
    return [];
  }

  const owned = await indexer
    .select({ id: objekts.id })
    .from(objekts)
    .where(
      and(inArray(objekts.id, [...tokenIds]), eq(objekts.owner, addr(address))),
    );
  return owned.map((objekt) => objekt.id);
}

type UnlinkOutcome =
  | Extract<UnlinkCheck, { status: "blocked" }>
  | { status: "unlinked"; link: LinkedCosmo; endedOfferIds: string[] };

/**
 * Unlink one of the user's COSMO accounts. The pending offers pinned to the
 * address are read first, so the user and every counterparty can be locked
 * together `FOR NO KEY UPDATE` in id order (docs/locking.md). Under the lock
 * an actively banned user is refused, since unlinking frees the address, and
 * live trades and open listings at the address block it. An offer from a user
 * the lock missed refuses with a retry. Then the link goes, with its history
 * row; the user's entries for its tokens, the address's pins, locks and
 * legacy lists are deleted and a binder cover among those tokens is cleared,
 * in the drain-outbox task's table order so the two never deadlock; and only
 * then do the offers close, as the user's own withdrawal or decline. The
 * caller clears the pin caches of the address and the user's other links
 * after commit.
 */
export async function unlinkCosmo(
  userId: string,
  address: string,
): Promise<UnlinkOutcome> {
  const entryTokens = await entryTokensAt(userId, address);

  return await db.transaction(async (tx): Promise<UnlinkOutcome> => {
    const pendingOffers = () =>
      tx
        .select({
          fromUserId: tradeOffers.fromUserId,
          toUserId: tradeOffers.toUserId,
        })
        .from(tradeOffers)
        .where(
          and(
            addressParty(userId, address),
            eq(tradeOffers.kind, "trade"),
            eq(tradeOffers.status, "pending"),
          ),
        );
    const users = await lockParties(
      tx,
      [
        userId,
        ...(await pendingOffers()).flatMap((offer) => [
          offer.fromUserId,
          offer.toUserId,
        ]),
      ],
      "no key update",
    );
    const caller = users.find((row) => row.id === userId);
    if (caller === undefined) {
      throw new ExpectedError("not_signed_in");
    }
    if (isBanActive(caller)) {
      throw new ExpectedError("cosmo_unlink_banned");
    }

    const { link, check } = await checkCosmoUnlink(tx, userId, address);
    if (check.status === "blocked") {
      return check;
    }

    // an offer sent while the lock waited, whose sender isn't locked, can't be closed safely
    const late = (await pendingOffers()).some((offer) =>
      [offer.fromUserId, offer.toUserId].some(
        (id) => id !== null && !users.some((row) => row.id === id),
      ),
    );
    if (late) {
      throw new ExpectedError("cosmo_unlink_offer_arrived");
    }

    await tx
      .update(cosmoAccounts)
      .set({ userId: null, isPrimary: false })
      .where(eq(cosmoAccounts.id, link.id));
    await recordCosmoLinkChanges(tx, [
      {
        cosmoAccountId: link.id,
        userId,
        event: "unlinked",
        reason: "user-unlinked",
      },
    ]);

    // the drain's order: list entries, pins, binder entries, covers, then offers
    if (entryTokens.length > 0) {
      await tx
        .delete(objektListEntries)
        .where(
          and(
            inArray(objektListEntries.tokenId, entryTokens),
            inArray(
              objektListEntries.objektListId,
              tx
                .select({ id: objektLists.id })
                .from(objektLists)
                .where(eq(objektLists.userId, userId)),
            ),
          ),
        );
    }
    await clearAddress(tx, link.address);
    if (entryTokens.length > 0) {
      await tx
        .delete(binderEntries)
        .where(
          and(
            inArray(binderEntries.tokenId, entryTokens.map(Number)),
            inArray(
              binderEntries.binderId,
              tx
                .select({ id: binders.id })
                .from(binders)
                .where(eq(binders.userId, userId)),
            ),
          ),
        );
      // a cover is one of its binder's entries, so one that left falls back to the collage
      await tx
        .update(binders)
        .set({ coverTokenId: null })
        .where(
          and(
            eq(binders.userId, userId),
            inArray(binders.coverTokenId, entryTokens.map(Number)),
          ),
        );
    }

    const endedOfferIds = await closeOpenOffers(tx, userId, {
      by: "unlink",
      address: link.address,
      notify: users,
    });

    return { status: "unlinked", link, endedOfferIds };
  });
}

/**
 * Make one of the user's links their primary, under their row lock so a
 * link or unlink can't run beside it. Two statements, because one `UPDATE`
 * swapping the flag can trip `cosmo_account_primary_idx` partway through.
 */
export async function setPrimaryCosmo(userId: string, address: string) {
  await db.transaction(async (tx) => {
    const [caller] = await lockParties(tx, [userId], "no key update");
    if (!caller) {
      throw new ExpectedError("not_signed_in");
    }

    const target = requireHeldLink(await getCosmoLinks(tx, userId), address);
    if (target.isPrimary) {
      return;
    }

    await tx
      .update(cosmoAccounts)
      .set({ isPrimary: false })
      .where(
        and(
          eq(cosmoAccounts.userId, userId),
          eq(cosmoAccounts.isPrimary, true),
        ),
      );
    await tx
      .update(cosmoAccounts)
      .set({ isPrimary: true })
      .where(
        and(
          eq(cosmoAccounts.userId, userId),
          eq(cosmoAccounts.address, target.address),
        ),
      );
  });
}

type PartialAccount = Omit<
  CosmoAccount,
  "id" | "cosmoId" | "userId" | "isPrimary"
>;

/**
 * Upsert COSMO accounts into the database without linking it to a user.
 * Used when caching profiles from `/@:username` and search results, so most
 * rows already exist and only new and renamed accounts reach the upsert, which
 * locks, and so rewrites, every row it meets whether or not it changes it.
 */
export async function cacheAccounts(accounts: PartialAccount[]) {
  // deduplicate accounts by address to prevent constraint violations
  const uniqueAccounts = accounts.reduce((acc, account) => {
    acc.set(account.address, account);
    return acc;
  }, new Map<string, PartialAccount>());

  if (uniqueAccounts.size === 0) {
    return;
  }

  const stored = await db
    .select({
      address: cosmoAccounts.address,
      username: cosmoAccounts.username,
    })
    .from(cosmoAccounts)
    .where(inArray(cosmoAccounts.address, Array.from(uniqueAccounts.keys())));
  const usernames = new Map(
    stored.map((account) => [addr(account.address), account.username]),
  );
  const changed = Array.from(uniqueAccounts.values()).filter(
    (account) => usernames.get(addr(account.address)) !== account.username,
  );

  if (changed.length === 0) {
    return;
  }

  await db
    .insert(cosmoAccounts)
    .values(changed)
    .onConflictDoUpdate({
      target: cosmoAccounts.address,
      set: {
        username: sql.raw(`excluded.${cosmoAccounts.username.name}`),
      },
      // compared as text, because citext would treat a change of case as no change
      setWhere: sql`${cosmoAccounts.username}::text is distinct from excluded.username::text`,
    });
}

/**
 * Search the database for accounts with a username starting with the query.
 * Fallback for when the COSMO user search API is unavailable.
 */
export async function searchCosmoAccounts(
  query: string,
): Promise<CosmoSearchResult> {
  if (query.length < 2) {
    return { hasNext: false, nextStartAfter: null, results: [] };
  }

  const users = await db
    .select({
      cosmoId: cosmoAccounts.cosmoId,
      username: cosmoAccounts.username,
      address: cosmoAccounts.address,
    })
    .from(cosmoAccounts)
    // matches cosmo_account_username_prefix_idx, keeping citext's case-insensitive match
    .where(
      like(
        sql`lower(${cosmoAccounts.username}::text)`,
        sql`lower(${prefixPattern(query)})`,
      ),
    )
    .limit(100);

  return {
    hasNext: false,
    nextStartAfter: null,
    results: users.map((result) => ({
      id: result.cosmoId ?? 0,
      nickname: result.username,
      address: result.address,
      profileImageUrl: "",
      userProfiles: [],
    })),
  };
}

type KnownAddress = {
  address: string;
  username: string;
  // R2 key of the linked user's profile picture, null without a link or a picture
  avatar: string | null;
};

/**
 * Fetch all known addresses from the database, each with the profile picture
 * of the user who linked it.
 * Returns a Map with lowercase addresses as keys for O(1) lookups.
 */
export async function fetchKnownAddresses(addresses: string[]) {
  if (addresses.length === 0) {
    return new Map<string, KnownAddress>();
  }

  // fetch known profiles
  const results = await db.query.cosmoAccounts.findMany({
    where: {
      address: {
        in: addresses,
      },
    },
    columns: {
      address: true,
      username: true,
    },
    with: { user: { columns: { avatar: true } } },
  });

  // convert to Map for O(1) lookups
  return new Map<string, KnownAddress>(
    results.map(({ user, ...account }) => [
      addr(account.address),
      { ...account, avatar: user?.avatar ?? null },
    ]),
  );
}

/**
 * Safely convert a COSMO account object for public use.
 */
export function toPublicCosmo(cosmo: undefined): undefined;
export function toPublicCosmo(
  cosmo: Pick<CosmoAccount, "username" | "address">,
): PublicCosmo;
export function toPublicCosmo(
  cosmo: Pick<CosmoAccount, "username" | "address"> | undefined,
): PublicCosmo | undefined {
  if (!cosmo) {
    return undefined;
  }

  // SAFETY: PublicCosmo is brand-typed; a cast is the only constructor
  return {
    username: cosmo.username,
    address: cosmo.address,
    isAddress: false,
  } as PublicCosmo;
}
