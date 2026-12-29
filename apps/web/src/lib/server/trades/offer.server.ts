import { tradingRefusal } from "@apollo/auth/market-ban";
import {
  cosmoAccounts,
  objektListEntries,
  objektLists,
  tradeOfferItems,
  tradeOffers,
} from "@apollo/database/web/schema";
import type { NewTradeOfferItem } from "@apollo/database/web/types";
import type { TradeWant } from "@apollo/trades/allocate";
import { firstRefusal, pickSerials } from "@apollo/trades/holdings";
import { OFFER_WINDOW } from "@apollo/trades/timers";
import { and, desc, eq, exists, inArray, isNotNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { ExpectedError } from "../../universal/errors/expected";
import type { OfferAccountSerials, OfferSerials } from "../../universal/trades";
import { requireHeldAddress } from "../cosmo-accounts.server";
import { db, type WebTx } from "../db";
import { tradePair } from "../objekts/lists.server";
import { readReprintIds } from "../objekts/reprints.server";
import {
  readCandidates,
  readIndexerTokens,
  readWebTokenFlags,
  type TokenHoldings,
  type TokenState,
  unusableTokensAt,
} from "./holdings.server";
import type { ListingActor } from "./listings.server";
import { heldAddress } from "./poster.server";
import {
  insertTradeEvent,
  type LockedUser,
  readLockedLinks,
  refuseToken,
  refuseTrade,
} from "./trade.server";

/**
 * An offer or counter from the actor, as its preflight checked it: who it
 * goes to, their account it takes the `get` tokens from, and the indexer's
 * state of every token on both sides.
 */
type OfferPreflight = {
  toUserId: string;
  toAddress: string;
  give: readonly number[];
  get: readonly number[];
  tokens: ReadonlyMap<number, TokenState>;
};

/**
 * The checks a send or a counter runs without a lock, from its sender's
 * side, whose `give` tokens come from `actor.address`: not to themselves, a
 * counterparty with a COSMO link and, for a send, a discoverable have list
 * paired with a discoverable want list (the people Trade Matches shows),
 * then who holds every token. A send takes every `get` token from the one
 * account of theirs holding the first of them that any of their accounts
 * holds, or their primary when none does; a counter from the account the
 * offer it answers pinned, while they still hold it. The sender's own token
 * is named with why; a token on the counterparty's side, one at another of
 * their accounts included, is named as unavailable, never why.
 */
export async function preflightOffer(
  actor: ListingActor,
  offer: Omit<OfferPreflight, "toAddress" | "tokens">,
  to: { kind: "send" } | { kind: "counter"; address: string },
): Promise<OfferPreflight> {
  if (offer.toUserId === actor.userId) refuseTrade("offer_own");

  // the counterparty's links, primary first, and for a send only with their trade pair, in one statement
  const h = alias(objektLists, "h");
  const w = alias(objektLists, "w");
  const links = await db
    .select({ address: cosmoAccounts.address })
    .from(cosmoAccounts)
    .where(
      and(
        eq(cosmoAccounts.userId, offer.toUserId),
        to.kind === "send"
          ? exists(
              db
                .select({ id: h.id })
                .from(h)
                .innerJoin(w, tradePair(h, w))
                .where(eq(h.userId, cosmoAccounts.userId)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(cosmoAccounts.isPrimary));
  // a send falls back to their primary, a counter keeps the account the offer it answers pinned
  const fallback = to.kind === "send" ? links[0]?.address : heldAddress(links, to.address);
  if (fallback === undefined) {
    refuseTrade("offer_unavailable");
  }

  // ownership on the indexer; locks and live trades are read under the lock
  const tokens = await readIndexerTokens([...offer.give, ...offer.get]);
  const toAddress =
    to.kind === "counter"
      ? fallback
      : (offer.get.flatMap((tokenId) => {
          const state = tokens.get(tokenId);
          return state?.kind === "found" ? (heldAddress(links, state.owner) ?? []) : [];
        })[0] ?? fallback);
  const unflagged = {
    states: tokens,
    locked: new Set(),
    live: new Set(),
  } satisfies TokenHoldings;
  const mine = firstRefusal(offer.give, unflagged, actor.address);
  if (mine) refuseToken(mine);
  const theirs = firstRefusal(offer.get, unflagged, toAddress);
  if (theirs) {
    // names the other party's copy but never why, so the page can drop it
    throw new ExpectedError("offer_unavailable", { tokenId: theirs.tokenId });
  }
  return { ...offer, toAddress, tokens };
}

/**
 * Re-judges an offer under its parties' locks, once the caller has refused
 * an actor who is gone or banned: the actor still holding the address
 * they're held to (the account their input named for a send, the one the
 * offer pinned for a counter or an accept), the counterparty unbanned and
 * still holding the address the preflight judged or the offer pinned, then
 * the locks and live trades on each side's tokens, the actor's first.
 * Returns both addresses as stored, as the lock read the links, which an
 * offer pins, and the counterparty's locked row.
 */
export async function recheckOffer(
  tx: WebTx,
  actor: ListingActor,
  users: readonly LockedUser[],
  preflight: OfferPreflight,
) {
  const linksOf = await readLockedLinks(tx, [actor.userId, preflight.toUserId]);
  // the actor's account as their input or the offer named it
  const fromAddress = requireHeldAddress(linksOf(actor.userId), actor.address);
  // the counterparty as the preflight judged them
  const recipient = users.find((row) => row.id === preflight.toUserId);
  const toAddress = heldAddress(linksOf(preflight.toUserId), preflight.toAddress);
  if (!recipient || tradingRefusal(recipient) !== null || toAddress === undefined) {
    refuseTrade("offer_unavailable");
  }

  // each side's locks and live trades, under the lock
  const mine = firstRefusal(
    preflight.give,
    {
      states: preflight.tokens,
      ...(await readWebTokenFlags(tx, fromAddress, preflight.give)),
    },
    fromAddress,
  );
  if (mine) refuseToken(mine);
  const theirs = firstRefusal(
    preflight.get,
    {
      states: preflight.tokens,
      ...(await readWebTokenFlags(tx, toAddress, preflight.get)),
    },
    toAddress,
  );
  if (theirs) {
    throw new ExpectedError("offer_unavailable", { tokenId: theirs.tokenId });
  }
  return { fromAddress, toAddress, recipient };
}

/**
 * Creates a pending offer the actor proposes as its `from` side, under
 * `parentId` when it counters one, with both addresses pinned and its 72
 * hours counted on the database's clock. `give` is sent by `from` and `get`
 * by `to`, and none of it is live until the offer is accepted. Starts its
 * timeline and returns its id.
 */
export async function insertOffer(
  tx: WebTx,
  actor: ListingActor,
  preflight: OfferPreflight,
  { fromAddress, toAddress }: Awaited<ReturnType<typeof recheckOffer>>,
  parentId: string | null,
) {
  const [offer] = await tx
    .insert(tradeOffers)
    .values({
      kind: "trade",
      status: "pending",
      fromUserId: actor.userId,
      toUserId: preflight.toUserId,
      fromAddress,
      toAddress,
      parentId,
      proposedBy: "from",
      expiresAt: sql`now() + make_interval(secs => ${OFFER_WINDOW / 1000})`,
    })
    .returning({ id: tradeOffers.id });
  if (!offer) throw new Error("Offer insert returned no row");

  // nothing is reserved until the offer is accepted
  await tx.insert(tradeOfferItems).values(
    (
      [
        ["from", preflight.give],
        ["to", preflight.get],
      ] as const
    ).flatMap(([sender, tokenIds]) =>
      tokenIds.flatMap((tokenId) => {
        const state = preflight.tokens.get(tokenId);
        return state?.kind === "found"
          ? [
              {
                offerId: offer.id,
                sender,
                kind: "objekt",
                tokenId,
                ...state.attributes,
              } satisfies NewTradeOfferItem,
            ]
          : [];
      }),
    ),
  );
  await insertTradeEvent(tx, offer.id, { type: "offered" });
  return offer.id;
}

/**
 * The copy of each collection a direct offer between the caller and the
 * partner would trade: the caller's for `give` from their account
 * `caller.address`, and the partner's for `get` from each of `accounts`,
 * theirs to take from. A token one of their have lists names comes first
 * (the caller's lists in a trade pair, the partner's discoverable ones)
 * while that account can offer it, else the highest-serial copy it could
 * offer. A collection without one is null. Sending re-checks whatever
 * changes after this.
 */
export async function readOfferSerials(
  caller: ListingActor,
  partner: {
    userId: string;
    accounts: readonly { address: string; username: string }[];
  },
  slugs: { give: readonly string[]; get: readonly string[] },
): Promise<OfferSerials> {
  /**
   * The tokens each side's have lists name, oldest entry first: the
   * caller's lists in a trade pair and the partner's discoverable ones.
   * Read from the two users' lists, so the plan can walk each list's
   * entries by its id rather than a collection's across everyone's lists.
   */
  const h = alias(objektLists, "h");
  const w = alias(objektLists, "w");
  const rows = await db
    .select({
      userId: h.userId,
      slug: objektListEntries.collectionId,
      tokenId: objektListEntries.tokenId,
    })
    .from(h)
    .innerJoin(w, tradePair(h, w, false))
    .innerJoin(objektListEntries, eq(objektListEntries.objektListId, h.id))
    .where(
      and(
        isNotNull(objektListEntries.tokenId),
        or(
          and(
            eq(h.userId, caller.userId),
            inArray(objektListEntries.collectionId, [...slugs.give]),
          ),
          and(
            eq(h.userId, partner.userId),
            tradePair(h, w),
            inArray(objektListEntries.collectionId, [...slugs.get]),
          ),
        ),
      ),
    )
    .orderBy(objektListEntries.createdAt);
  const namedBy = (owner: string) =>
    new Map(
      [
        ...Map.groupBy(
          rows.flatMap(({ userId, tokenId, slug }) =>
            userId === owner && tokenId !== null ? [{ slug, tokenId: Number(tokenId) }] : [],
          ),
          (entry) => entry.slug,
        ),
      ].map(([slug, entries]) => [slug, entries.map((entry) => entry.tokenId)]),
    );
  const mine = namedBy(caller.userId);
  const theirs = namedBy(partner.userId);

  // who holds the named tokens
  const ids = [...mine.values(), ...theirs.values()].flat();
  const tokens = ids.length ? await readIndexerTokens(ids) : new Map<number, TokenState>();

  const exact = (some: readonly string[]) =>
    some.map((slug): TradeWant => ({ kind: "exact", slug, count: 1, version: null }));
  // every account's locks, with the live tokens among both sides' collections
  const unusableAt = await unusableTokensAt(
    [
      ...(slugs.give.length ? [caller.address] : []),
      ...(slugs.get.length ? partner.accounts.map((account) => account.address) : []),
    ],
    exact([...new Set([...slugs.give, ...slugs.get])]),
  );

  /**
   * One side's named token for each collection while it can still offer
   * it, else its highest-serial usable copy, which is read only for the
   * collections no named token covers.
   */
  const pick = async (
    address: string,
    side: readonly string[],
    sideNamed: ReadonlyMap<string, readonly number[]>,
  ) => {
    if (side.length === 0) return {};
    const unusable = unusableAt(address);
    const covered = pickSerials(side, sideNamed, tokens, address, unusable, new Map());
    const best = await readCandidates(
      address,
      exact(side.filter((slug) => covered[slug] === null)),
      1,
      unusable,
    );
    const reprints = await readReprintIds(best.map((copy) => copy.tokenId));
    return pickSerials(
      side,
      sideNamed,
      tokens,
      address,
      unusable,
      new Map(
        best.map((copy) => [
          copy.attributes.slug,
          [
            {
              tokenId: copy.tokenId,
              serial: copy.serial,
              isReprint: reprints.has(copy.tokenId),
            },
          ],
        ]),
      ),
    );
  };
  const give = await pick(caller.address, slugs.give, mine);
  // one account at a time, since each reads the indexer
  const get: OfferAccountSerials[] = [];
  for (const { address, username } of partner.accounts) {
    get.push({
      address,
      username,
      serials: await pick(address, slugs.get, theirs),
    });
  }
  return { give, get };
}
