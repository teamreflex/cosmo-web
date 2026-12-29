import { sum } from "@/lib/utils";
import {
  tradeListingWantOptions,
  tradeListingWantRanges,
  tradeListingWants,
  tradeMessages,
  tradeOfferItems,
  tradeOffers,
  user,
} from "@apollo/database/web/schema";
import {
  bumpUpdatedAt,
  listingPoolState,
  listingTakenUnits,
  wantGiven,
} from "@apollo/database/web/sql";
import type {
  NewTradeListingWant,
  NewTradeListingWantRange,
  NewTradeOfferItem,
  TradeEvent,
  TradeOffer,
  TradeOfferStatus,
  TradeSide,
  TradeStatus,
} from "@apollo/database/web/types";
import { creditTokens, type InventoryObjekt, neededWants } from "@apollo/trades/allocate";
import { firstRefusal } from "@apollo/trades/holdings";
import {
  editUnitsRefusal,
  type ListingUnits,
  listingUnits,
  type OfferEvent,
  offerTransition,
} from "@apollo/trades/lifecycle";
import { choiceRepeats, type ListingInput } from "@apollo/trades/listing";
import { type ListingPayment, type PaymentTerms, toNumeric } from "@apollo/trades/payment";
import type { ObjektAttributes } from "@apollo/trades/range";
import { BUMP_WINDOW, MAX_BUMPS } from "@apollo/trades/timers";
import { and, asc, desc, eq, gt, inArray, lte, sql } from "drizzle-orm";
import { ExpectedError } from "../../universal/errors/expected";
import type { TradeErrorCode } from "../../universal/errors/trades";
import { type TokenRefusal, wantTerms } from "../../universal/trade-listings";
import { requireLinkedAddress } from "../cosmo-accounts.server";
import { db, type DbOrTx, type WebTx } from "../db";
import { assertSupportedCurrency } from "../objekts/fx.server";
import {
  readIndexerTokens,
  readTokenStates,
  readWebTokenFlags,
  type ResolvedWant,
  resolveWants,
  type TokenHoldings,
  wantedCopy,
} from "./holdings.server";
import { type LockedUser, lockParties, notifyEach, refusePoster } from "./trade.server";

/**
 * The signed-in user acting on a listing, with the COSMO address of theirs
 * it acts as, checked with requireLinkedAddress().
 */
export type ListingActor = { userId: string; address: string };

export function posterRow(executor: DbOrTx, userId: string) {
  return executor
    .select({ banned: user.banned, banExpires: user.banExpires })
    .from(user)
    .where(eq(user.id, userId));
}

/**
 * Locks the poster's row `FOR SHARE`, with the claimers of the listing's
 * pending offers the write ends in the same statement (lockParties), so an
 * account deletion or a ban can't land halfway through the write, and
 * refuses a poster who is gone or banned. Returns the locked rows.
 */
export async function lockPoster(
  tx: WebTx,
  userId: string,
  claimerIds: readonly (string | null)[] = [],
) {
  const users = await lockParties(tx, [userId, ...claimerIds]);
  refusePoster(users.find((row) => row.id === userId));
  return users;
}

/**
 * Locks the poster, and any claimers, as lockPoster does, and returns the
 * actor's address as stored with the locked rows, refusing as
 * requireLinkedAddress() does once the poster no longer holds it:
 * `cosmo_not_held` while they link others, `cosmo_not_linked` while they link
 * none. The links are read after the lock, so
 * an unlink of the address waits for the write or refuses it.
 */
export async function lockLinkedPoster(
  tx: WebTx,
  actor: ListingActor,
  claimerIds: readonly (string | null)[] = [],
) {
  const users = await lockPoster(tx, actor.userId, claimerIds);
  return {
    address: await requireLinkedAddress(tx, actor.userId, actor.address),
    users,
  };
}

/**
 * A trade from a listing, its claimer, the option it gives, and who proposed
 * it: the claimer (`to`) an offer or a counter to the poster's, the poster
 * (`from`) a counter to the claimer's.
 */
type ListingTrade = {
  id: string;
  toUserId: string | null;
  option: number | null;
  proposedBy: TradeSide | null;
};

const listingTradeColumns = {
  id: tradeOffers.id,
  toUserId: tradeOffers.toUserId,
  option: tradeOffers.listingOption,
  proposedBy: tradeOffers.proposedBy,
};

/**
 * The trades from the poster's listing in one of `statuses`, in id order:
 * their poster's items keep the listing's id. An edit or a withdrawal reads
 * its pending offers before its transaction, to lock their claimers with
 * the poster and then the offers before the listing (docs/locking.md). An
 * edit reads its live trades too, and both again once it holds the listing,
 * after which no offer can be sent and no trade can start.
 */
export function listingTrades(
  executor: DbOrTx,
  posterId: string,
  listingId: string,
  statuses: readonly TradeStatus[],
): Promise<ListingTrade[]> {
  return executor
    .selectDistinct(listingTradeColumns)
    .from(tradeOfferItems)
    .innerJoin(tradeOffers, eq(tradeOffers.id, tradeOfferItems.offerId))
    .where(
      and(
        eq(tradeOfferItems.listingId, listingId),
        eq(tradeOffers.kind, "trade"),
        inArray(tradeOffers.status, [...statuses]),
        eq(tradeOffers.fromUserId, posterId),
      ),
    )
    .orderBy(asc(tradeOffers.id));
}

/**
 * Locks the trades among `trades` that are still in one of `statuses`, in
 * id order, after the users and before the listing, live trades before
 * pending offers (docs/locking.md), and returns them. One that moved on
 * since the unlocked read is left alone.
 */
export async function lockListingTrades(
  tx: WebTx,
  trades: readonly ListingTrade[],
  statuses: readonly TradeStatus[],
): Promise<ListingTrade[]> {
  if (trades.length === 0) return [];
  return tx
    .select(listingTradeColumns)
    .from(tradeOffers)
    .where(
      and(
        inArray(
          tradeOffers.id,
          trades.map(({ id }) => id),
        ),
        inArray(tradeOffers.status, [...statuses]),
      ),
    )
    .orderBy(asc(tradeOffers.id))
    .for("no key update");
}

/**
 * How an edit or a withdrawal ends each kind of pending offer on the listing: the event it moves
 * by, the timeline's entry, and the notification its claimer gets, none for the poster's own
 * counter, whose poster ended it.
 */
const listingOfferEndings = {
  edit: {
    claimer: {
      event: "go_stale",
      entry: { type: "stale", reason: "edited" },
      notify: "offer_stale",
    },
    poster: {
      event: "go_stale",
      entry: { type: "stale", reason: "edited" },
      notify: null,
    },
  },
  withdraw: {
    claimer: {
      event: "decline",
      entry: { type: "declined", by: "listing" },
      notify: "offer_declined",
    },
    poster: {
      event: "withdraw",
      entry: { type: "withdrawn", by: "from" },
      notify: null,
    },
  },
} as const satisfies Record<
  "edit" | "withdraw",
  Record<
    "claimer" | "poster",
    {
      event: OfferEvent;
      entry: TradeEvent;
      notify: "offer_stale" | "offer_declined" | null;
    }
  >
>;

/**
 * Ends the locked pending offers on a listing its poster edited or withdrew, each in a guarded
 * update by who proposed it (listingOfferEndings). `users` are the rows lockPoster locked.
 * Returns the ended offers' ids, to publish after commit.
 */
export async function endListingOffers(
  tx: WebTx,
  posterId: string,
  offers: readonly ListingTrade[],
  users: readonly LockedUser[],
  ending: "edit" | "withdraw",
) {
  const ended: string[] = [];
  for (const [proposer, offered] of Map.groupBy(offers, (offer) =>
    offer.proposedBy === "from" ? "poster" : "claimer",
  )) {
    const { event, entry, notify } = listingOfferEndings[ending][proposer];
    const { from, to } = offerTransition(event);
    const rows = await tx
      .update(tradeOffers)
      .set({ status: to, endedAt: sql`now()`, updatedAt: bumpUpdatedAt })
      .where(
        and(
          inArray(
            tradeOffers.id,
            offered.map(({ id }) => id),
          ),
          eq(tradeOffers.status, from),
        ),
      )
      .returning({ id: tradeOffers.id, toUserId: tradeOffers.toUserId });
    if (rows.length === 0) continue;

    await tx.insert(tradeMessages).values(
      rows.map(({ id }): typeof tradeMessages.$inferInsert => ({
        tradeId: id,
        kind: "event",
        event: entry,
      })),
    );
    if (notify !== null) {
      await notifyEach(
        tx,
        rows.flatMap((offer) =>
          users.flatMap((recipient) =>
            recipient.id === offer.toUserId
              ? [
                  {
                    recipient,
                    notification: {
                      type: notify,
                      offerId: offer.id,
                      actorId: posterId,
                      tokenId: null,
                    },
                  },
                ]
              : [],
          ),
        ),
      );
    }
    ended.push(...rows.map(({ id }) => id));
  }
  return ended;
}

/**
 * The caller's own listing by id, with its address and units' columns. Other people's listings and trade rows read as missing, so a refusal never says what someone else's row is.
 */
export function ownListing(executor: DbOrTx, userId: string, listingId: string) {
  return executor
    .select({
      id: tradeOffers.id,
      status: tradeOffers.status,
      fromAddress: tradeOffers.fromAddress,
      unitSize: tradeOffers.unitSize,
      maxUnits: tradeOffers.maxUnits,
    })
    .from(tradeOffers)
    .where(
      and(
        eq(tradeOffers.id, listingId),
        eq(tradeOffers.kind, "listing"),
        eq(tradeOffers.fromUserId, userId),
      ),
    );
}

/**
 * The user's bumps in the last BUMP_WINDOW, latest first and at most MAX_BUMPS of them, closed
 * listings' included. A listing's one `bumped_at` is enough because BUMP_WINDOW is never longer
 * than BUMP_COOLDOWN. Posting sets it too, but a listing posted in that span can't have been bumped
 * yet, so only older ones count.
 */
export async function readRecentBumps(executor: DbOrTx, userId: string) {
  const since = sql`now() - make_interval(secs => ${BUMP_WINDOW / 1000})`;
  const rows = await executor
    .select({ bumpedAt: tradeOffers.bumpedAt })
    .from(tradeOffers)
    .where(
      and(
        eq(tradeOffers.kind, "listing"),
        eq(tradeOffers.fromUserId, userId),
        lte(tradeOffers.createdAt, since),
        gt(tradeOffers.bumpedAt, since),
      ),
    )
    .orderBy(desc(tradeOffers.bumpedAt))
    .limit(MAX_BUMPS);
  return rows.map(({ bumpedAt }) => bumpedAt);
}

/**
 * The listing a composer read names as the one it edits, once it's the
 * caller's, so the read can exempt its own trades as Save does. Someone
 * else's listing is not found.
 */
export async function editedListing(userId: string, listingId: string | undefined) {
  if (listingId === undefined) return undefined;
  const [listing] = await ownListing(db, userId, listingId);
  if (!listing) throw new ExpectedError("listing_not_found");
  return listingId;
}

export function listingRefusal(
  listing: { status: TradeOfferStatus } | undefined,
): TradeErrorCode | null {
  if (!listing) return "listing_not_found";
  return listing.status === "open" ? null : "listing_closed";
}

export function refuseEdit<TListing extends { status: TradeOfferStatus }>(
  listing: TListing | undefined,
): asserts listing is TListing {
  const refusal = listingRefusal(listing);
  if (refusal !== null) throw new ExpectedError(refusal);
}

// an objekt the listing offers, with the values its item copies
type PoolObjekt = ObjektAttributes & { tokenId: number };

// an option, and how many trades fill it (`needed` over the row's count), null for no end of them
type CheckedOption = {
  wants: ResolvedWant[];
  payment: ListingPayment | null;
  trades: number | null;
};

type CheckedTerms = {
  kind: "checked";
  tokenIds: number[];
  holdings: TokenHoldings;
  offered: PoolObjekt[];
  options: CheckedOption[];
  payment: PaymentTerms | null;
  editedListing: string | undefined;
};

/**
 * Checks a listing's terms before any transaction opens: a payment's
 * currency must have a rate, every want of every option must be fillable,
 * then every offered token must be the poster's to offer. Returns the
 * indexer values to copy. An edit passes its listing as `editedListing`,
 * so objekts live in the listing's own trades can stay in its pool.
 */
export async function checkTerms(
  address: string,
  input: ListingInput,
  editedListing?: string,
): Promise<CheckedTerms | TokenRefusal> {
  if (input.payment !== null) {
    await assertSupportedCurrency(input.payment.currency);
  }
  const tokenIds = input.offered.map(({ tokenId }) => tokenId);
  // one indexer read for every option's rows, split back in posted order
  const resolved = await resolveWants(input.options.flatMap((option) => option.wants));
  let start = 0;
  const options = input.options.map((option) => {
    const wants = resolved.slice(start, start + option.wants.length);
    start += option.wants.length;
    return { wants, payment: option.payment, trades: option.trades };
  });
  const holdings = await readTokenStates(address, tokenIds, editedListing);

  return (
    firstRefusal(tokenIds, holdings, address) ?? {
      kind: "checked",
      tokenIds,
      holdings,
      offered: tokenIds.flatMap((tokenId) => {
        const state = holdings.states.get(tokenId);
        return state?.kind === "found" ? [{ tokenId, ...state.attributes }] : [];
      }),
      options,
      payment: input.payment,
      editedListing,
    }
  );
}

/**
 * The listing row's unit columns (ListingUnits): a pool listing's unit
 * size, or a buy listing's most units.
 */
export function unitColumns(
  units: ListingUnits,
): Pick<typeof tradeOffers.$inferInsert, "unitSize" | "maxUnits"> {
  return units.kind === "pool"
    ? { unitSize: units.unitSize, maxUnits: null }
    : { unitSize: null, maxUnits: units.maxUnits };
}

/**
 * Refuses an edit of a locked listing whose units its trades rule out (editUnitsRefusal()): a change of kind while it has a live or completed trade, or a buy listing's most units below what its trades hold. A pool listing staying a pool listing can't be refused, so its trades go unread. They are read in a statement of their own after the lock, which sees every trade committed while the edit waited for it, where a subquery in the locking statement would read the snapshot taken before.
 */
export async function refuseUnitsChange(
  tx: WebTx,
  listing: Pick<TradeOffer, "id" | "unitSize" | "maxUnits">,
  units: ListingUnits,
) {
  const held = listingUnits(listing);
  if (held.kind === "pool" && units.kind === "pool") return;
  const [trades] = await tx
    .select({
      live: listingPoolState.live,
      completed: listingPoolState.completed,
      taken: listingTakenUnits(tradeOffers),
      completedUnits: listingPoolState.completedUnits,
    })
    .from(tradeOffers)
    .where(eq(tradeOffers.id, listing.id));
  if (trades === undefined) return;
  switch (editUnitsRefusal(units, { ...trades, units: held })) {
    case "kind_fixed":
      throw new ExpectedError("listing_kind_fixed");
    case "units_taken":
      throw new ExpectedError("listing_units_taken");
    case null:
      return;
  }
}

/**
 * Whether the listing closes once it has everything it asks for, and how many objekts its completed
 * trades gave toward that, as receivedTotal() counts them. Read once the edit holds the listing,
 * since a trade may complete while it waits.
 */
export async function readReceived(tx: WebTx, listingId: string) {
  const wants = await tx
    .select({
      needed: tradeListingWants.needed,
      received: wantGiven(tradeListingWants, ["completed"]),
    })
    .from(tradeListingWants)
    .where(eq(tradeListingWants.listingId, listingId));
  return {
    closes: wants.some((want) => want.needed !== null),
    received: sum(wants, (want) => want.received),
  };
}

/**
 * The edited terms of a listing that closed once it had everything, and still should. Terms whose
 * one trade takes the whole pool leave their options without a goal (closingTrades()), since that
 * trade closes a new listing. This one may have a live trade bringing what the poster asks for
 * after its own objekts left the pool, so each option keeps needing one trade, but for an "any of"
 * row that takes copies, which no goal allows.
 */
export function keepNeeds(terms: CheckedTerms): CheckedTerms {
  return {
    ...terms,
    options: terms.options.map((option) =>
      option.wants.length === 0 || option.wants.some((want) => choiceRepeats(want, 1))
        ? option
        : { ...option, trades: option.trades ?? 1 },
    ),
  };
}

/**
 * The listing row's payment columns: who sends the payment, the methods it
 * may arrive by and its offer mode. All empty without a payment.
 */
export function paymentColumns(
  payment: PaymentTerms | null,
): Pick<typeof tradeOffers.$inferInsert, "paymentSide" | "paymentMethods" | "offers"> {
  return payment === null
    ? { paymentSide: null, paymentMethods: [], offers: null }
    : {
        paymentSide: payment.side,
        paymentMethods: payment.methods,
        offers: payment.mode,
      };
}

/**
 * Re-reads locks and live trades under the poster's lock, since either can
 * change after the indexer checks.
 */
export async function recheckTokens(tx: WebTx, address: string, terms: CheckedTerms) {
  const flags = await readWebTokenFlags(tx, address, terms.tokenIds, terms.editedListing);
  return firstRefusal(terms.tokenIds, { states: terms.holdings.states, ...flags }, address);
}

const distinct = (values: string[]) => [...new Set(values)];

/**
 * The listing-level arrays: every value any offered objekt has, deduped.
 */
export function listingArrays(offered: PoolObjekt[]) {
  return {
    slugs: distinct(offered.map((token) => token.slug)),
    artists: distinct(offered.map((token) => token.artist)),
    seasons: distinct(offered.map((token) => token.season)),
    // every member the offered collections name, as the feed's member filter matches items
    members: distinct(offered.flatMap((token) => token.members)),
    classes: distinct(offered.map((token) => token.class)),
    onOfflines: distinct(offered.map((token) => token.onOffline)),
    collectionNos: distinct(offered.map((token) => token.collectionNo)),
  };
}

function wantRow(
  listingId: string,
  option: number,
  want: ResolvedWant,
  trades: number | null,
): NewTradeListingWant {
  const needed = trades === null ? null : want.count * trades;
  switch (want.kind) {
    case "exact":
      return {
        listingId,
        option,
        kind: "exact",
        count: want.count,
        needed,
        version: want.version,
        ...want.objekt,
      };
    case "range":
      return { listingId, option, kind: "range", count: want.count, needed, version: want.version };
    case "choice":
      return { listingId, option, kind: "choice", count: want.count, needed };
  }
}

/**
 * The listing's payment rows: one in each option the claimer's payment
 * prices, or the poster's one in option 0, which prices every option.
 */
function paymentRows(listingId: string, terms: CheckedTerms): NewTradeListingWant[] {
  const priced = terms.options.flatMap(({ payment }, option) =>
    payment === null ? [] : [{ option, payment }],
  );
  return (terms.payment?.side === "from" ? priced.slice(0, 1) : priced).map(
    ({ option, payment }) => ({
      listingId,
      option,
      kind: "payment",
      amount: payment.amount === null ? null : toNumeric(payment.amount),
      currency: payment.currency,
    }),
  );
}

/**
 * Inserts the listing's own items, never live and with no `listing_id` (none on a buy listing), then every option's objekt wants in one statement, in option order, so id order is the posted order, then its payment rows, then the collections of its choice rows and the ranges of its range rows.
 * Returns each option's objekt rows' ids, in posted order.
 */
export async function insertTerms(tx: WebTx, listingId: string, terms: CheckedTerms) {
  // a buy listing offers no objekts
  if (terms.offered.length > 0) {
    await tx.insert(tradeOfferItems).values(
      terms.offered.map(
        (token) =>
          ({
            offerId: listingId,
            sender: "from",
            kind: "objekt",
            live: false,
            ...token,
          }) satisfies NewTradeOfferItem,
      ),
    );
  }
  const wants = terms.options.flatMap((option, index) =>
    option.wants.map((want) => ({
      option: index,
      want,
      trades: option.trades,
    })),
  );
  // a sale asks for no objekts
  const inserted =
    wants.length === 0
      ? []
      : await tx
          .insert(tradeListingWants)
          .values(wants.map(({ option, want, trades }) => wantRow(listingId, option, want, trades)))
          .returning({ id: tradeListingWants.id });
  const ids = inserted.map(({ id }) => id).toSorted((a, b) => a - b);
  const payments = paymentRows(listingId, terms);
  if (payments.length > 0) {
    await tx.insert(tradeListingWants).values(payments);
  }
  const options = wants.flatMap(({ want }, index) => {
    const wantId = ids[index];
    return want.kind === "choice" && wantId !== undefined
      ? want.options.map((objekt) => ({ wantId, ...objekt }))
      : [];
  });
  const ranges = wants.flatMap(({ want }, index) => {
    const wantId = ids[index];
    return want.kind === "range" && wantId !== undefined
      ? want.ranges.map(
          (filter, position) =>
            ({
              wantId,
              position,
              artists: filter.artist,
              members: filter.member,
              collectionNos: filter.collectionNo,
              seasons: filter.season,
              classes: filter.class,
              onOfflines: filter.on_offline,
            }) satisfies NewTradeListingWantRange,
        )
      : [];
  });
  if (options.length) {
    await tx.insert(tradeListingWantOptions).values(options);
  }
  if (ranges.length) {
    await tx.insert(tradeListingWantRanges).values(ranges);
  }
  return terms.options.map((_, index) => ids.filter((_id, row) => wants[row]?.option === index));
}

/**
 * Points the claimers' tokens on the trades at the want row they count toward. The caller holds the
 * trades' locks, and a token is in at most one of them, so its id names one item of theirs.
 */
export async function linkTokens(
  tx: WebTx,
  tradeIds: readonly string[],
  tokenIds: readonly number[],
  wantId: number,
) {
  await tx
    .update(tradeOfferItems)
    .set({ wantId })
    .where(
      and(
        inArray(tradeOfferItems.offerId, [...tradeIds]),
        inArray(tradeOfferItems.tokenId, [...tokenIds]),
        eq(tradeOfferItems.sender, "to"),
      ),
    );
}

/**
 * The claimers' tokens on the trades, by trade, as want rows judge them. The indexer has their
 * versions, so an edit reads them before its transaction; a trade's items never change.
 */
export async function readGivenTokens(
  trades: readonly ListingTrade[],
): Promise<ReadonlyMap<string, InventoryObjekt[]>> {
  if (trades.length === 0) return new Map();
  const items = await db.query.tradeOfferItems.findMany({
    columns: { offerId: true, tokenId: true },
    where: {
      offerId: { in: trades.map(({ id }) => id) },
      sender: "to",
      kind: "objekt",
    },
    orderBy: { id: "asc" },
  });
  const states = await readIndexerTokens(items.flatMap(({ tokenId }) => tokenId ?? []));
  return new Map(
    [...Map.groupBy(items, ({ offerId }) => offerId)].map(([offerId, given]) => [
      offerId,
      given.flatMap(({ tokenId }) => {
        const state = tokenId === null ? undefined : states.get(tokenId);
        return state?.kind === "found" ? [{ tokenId: state.tokenId, ...wantedCopy(state) }] : [];
      }),
    ]),
  );
}

/**
 * Points the claimers' tokens on the listing's live trades (`given`, from readGivenTokens()) at the
 * want rows an edit just inserted (`wantIds`, from insertTerms()), as creditTokens() fits them, so
 * a listing that closes once it has everything it asks for still counts what those trades bring.
 * The caller holds the trades' locks, and the rows they pointed at are gone, which left them null.
 */
export async function creditLiveTrades(
  tx: WebTx,
  trades: readonly ListingTrade[],
  given: ReadonlyMap<string, InventoryObjekt[]>,
  terms: CheckedTerms,
  wantIds: readonly (readonly number[])[],
) {
  if (trades.length === 0 || terms.options.every((option) => option.trades === null)) {
    return;
  }
  const credited = creditTokens(
    terms.options.map((option) => neededWants(option.wants.map(wantTerms), option.trades)),
    trades.map(({ id, option }) => ({ option, tokens: given.get(id) ?? [] })),
  );
  for (const [wantId, tokens] of Map.groupBy(
    credited,
    ({ option, row }) => wantIds[option]?.[row],
  )) {
    if (wantId === undefined) continue;
    await linkTokens(
      tx,
      trades.map(({ id }) => id),
      tokens.map(({ tokenId }) => tokenId),
      wantId,
    );
  }
}
