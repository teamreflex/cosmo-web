import { isBanActive } from "@apollo/auth/guard";
import { tradeOfferItems, tradeOffers } from "@apollo/database/web/schema";
import { listingTakenUnits } from "@apollo/database/web/sql";
import {
  type NewTradeOfferItem,
  openTradeStatuses,
  type TradeOfferStatus,
  type TradeSide,
} from "@apollo/database/web/types";
import {
  allocate,
  listingUnitsLeft,
  offerUnits,
  postedWants,
  scaleWants,
  type TradeWant,
  unitsLeft,
  unitsOf,
} from "@apollo/trades/allocate";
import { validateAssignment } from "@apollo/trades/assignment";
import { firstRefusal } from "@apollo/trades/holdings";
import {
  type ClaimTerms,
  claimTerms,
  type ListingUnits,
  listingUnits,
  tradeListings,
} from "@apollo/trades/lifecycle";
import type { ClaimListingInput } from "@apollo/trades/listing";
import { toNumeric } from "@apollo/trades/payment";
import { CLAIM_WINDOW, OFFER_WINDOW } from "@apollo/trades/timers";
import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import type * as z from "zod";
import { holdsAddress } from "../../universal/cosmo-accounts";
import type { AuthErrorCode } from "../../universal/errors/auth";
import { ExpectedError } from "../../universal/errors/expected";
import type { TradeErrorCode } from "../../universal/errors/trades";
import {
  counterDiff,
  failedCheckError,
  type FailedOfferCheck,
  type ListingOption,
  listingOptions,
  offerRefusal,
  offerRefusalError,
  storedObjektItemSchema,
  storedOfferTerms,
  storedWantSchema,
  toTradeWant,
  tradeOption,
  tradePayment,
} from "../../universal/trade-listings";
import { db, type DbOrTx, type WebTx } from "../db";
import { storedWants } from "./feed.server";
import {
  readIndexerTokens,
  readSharedTokenFlags,
  readWebTokenFlags,
  type TokenState,
  wantedCopy,
} from "./holdings.server";
import type { ListingActor } from "./listings.server";
import { partyLinksColumns, posterBlocked, posterRefusal, unheldRefusal } from "./poster.server";
import {
  claimerLink,
  claimerRefusal,
  insertTradeEvent,
  type LockedTrade,
  type LockedUser,
  lockParties,
  notifyUsers,
  readLockedLinks,
  refuseLiveClash,
} from "./trade.server";

function refuse(code: TradeErrorCode | AuthErrorCode): never {
  throw new ExpectedError(code);
}

// refuses a failed check in the words of the side that sends the claim or counter (failedCheckError())
function refuseCheck(by: TradeSide, failed: FailedOfferCheck): never {
  throw failedCheckError(by, failed);
}

/**
 * Refuses a claim or a counter when the poster's account stops the listing (posterBlocked()): the
 * claimer learns only `listing_unavailable`, while the poster, countering, hears about their own
 * account, a ban before the listing's address.
 */
function refuseBlockedPoster(by: TradeSide, poster: Parameters<typeof posterBlocked>[0]): never {
  if (by === "to") refuse("listing_unavailable");
  if (poster !== null && isBanActive(poster)) refuse("forbidden");
  refuse(unheldRefusal(poster?.cosmoAccounts ?? []));
}

/**
 * Why a listing can't be claimed on the terms the claimer saw, judged on
 * its status first: a closed listing says so even when the claimer's view
 * is also stale.
 */
function statusRefusal(
  listing: { status: TradeOfferStatus; updatedAt: Date } | undefined,
  seen: Date,
): TradeErrorCode | null {
  if (!listing) return "listing_not_found";
  if (listing.status !== "open") return "listing_closed";
  return listing.updatedAt.getTime() === seen.getTime() ? null : "listing_updated";
}

function listingStatus(executor: DbOrTx, id: string) {
  return executor
    .select({ status: tradeOffers.status, updatedAt: tradeOffers.updatedAt })
    .from(tradeOffers)
    .where(eq(tradeOffers.id, id));
}

/**
 * Who sends a claim, an offer or a counter on a listing, and the claimer it judges.
 * The claimer sends with every link they hold, which `listing_own` reads; the poster sends only a
 * counter. `countered` is the offer a counter answers, which ends in the same transaction.
 */
export type ClaimSender =
  | {
      by: "to";
      claimer: ListingActor;
      links: readonly { address: string }[];
      countered: string | null;
    }
  | { by: "from"; claimer: ListingActor; countered: string };

// a claim's terms on the listing, which a counter takes from the offer it answers and its own input
type ClaimRequest = Omit<ClaimListingInput, "address">;

type Preflight = {
  listing: {
    id: string;
    fromUserId: string | null;
    fromAddress: string;
    units: ListingUnits;
    picked: z.output<typeof storedObjektItemSchema>[];
  };
  // the listing's option the claim gives, its index and its terms
  option: number;
  terms: ListingOption<TradeWant>;
  // every option's objekt rows, since trades that bring all of one leave no room in the others
  options: TradeWant[][];
  // each of the option's objekt rows: its id (wantIdsOf()), and the claimer's tokens for it
  wantIds: (number | null)[];
  rows: ClaimRequest["rows"];
  units: number;
  // the listing's updated_at the sender saw, which the listing lock's guard holds it to
  seen: Date;
  // the indexer's state of the picks and the claimer's tokens
  states: ReadonlyMap<number, TokenState>;
  submitted: number[];
  // a claim or an offer, and the payment per unit it records
  claim: ClaimTerms;
};

// each objekt row's id while it has needs, which a trade's items name to count toward them
function wantIdsOf(wants: ListingOption["wants"]) {
  return wants.map(({ id, goal }) => (goal === null ? null : id));
}

// the tokens the indexer knows, by id, as a want row judges them
function foundCopies(states: ReadonlyMap<number, TokenState>) {
  return new Map(
    [...states].flatMap(([tokenId, state]) =>
      state.kind === "found" ? [[tokenId, wantedCopy(state)] as const] : [],
    ),
  );
}

/**
 * The checks that need no lock, in claim precedence, for a claim, an offer or a counter alike.
 * Assignment is checked on every submitted token's indexer values whoever owns it, so a misfit row
 * is refused the same way however the tokens are held.
 * Whether it claims or sends an offer, and at what payment (claimTerms()), is decided from the
 * option as read here, which the lock's `updated_at` guard holds to.
 */
export async function preflightClaim(sender: ClaimSender, input: ClaimRequest): Promise<Preflight> {
  const row = await db.query.tradeOffers.findFirst({
    where: { id: input.listingId, kind: "listing" },
    columns: {
      id: true,
      status: true,
      fromUserId: true,
      fromAddress: true,
      unitSize: true,
      maxUnits: true,
      updatedAt: true,
      paymentSide: true,
      paymentMethods: true,
      offers: true,
    },
    with: {
      items: { where: { leftAt: { isNull: true } }, orderBy: { id: "asc" } },
      wants: storedWants,
      fromUser: {
        columns: { banned: true, banExpires: true },
        with: { cosmoAccounts: partyLinksColumns },
      },
    },
  });
  if (!row) refuse("listing_not_found");
  // theirs, or posted from an address they hold now under another user id, as a relinked one is
  if (
    sender.by === "to" &&
    (row.fromUserId === sender.claimer.userId || holdsAddress(sender.links, row.fromAddress))
  ) {
    refuse("listing_own");
  }
  const stale = statusRefusal(row, input.seen);
  if (stale) refuse(stale);
  const units = listingUnits(row);
  const options = listingOptions(row, row.wants);

  // a commit since the status read is the better answer to a refused pick
  const refuseAfterRecheck = async (refusal: () => never) => {
    const [now] = await listingStatus(db, row.id);
    const changed = statusRefusal(now, input.seen);
    if (changed) refuse(changed);
    refusal();
  };
  if (posterBlocked(row.fromUser, row.fromAddress)) {
    await refuseAfterRecheck(() => refuseBlockedPoster(sender.by, row.fromUser));
  }

  const pool = new Map(
    row.items.map((item) => {
      const parsed = storedObjektItemSchema.parse(item);
      return [parsed.tokenId, parsed];
    }),
  );
  const picked = input.picked.flatMap((tokenId) => pool.get(tokenId) ?? []);
  const chosen = options[input.option];
  const terms = chosen === undefined ? undefined : tradeOption(chosen);
  const claim = terms === undefined ? null : claimTerms(terms, input.amount);
  if (
    picked.length !== input.picked.length ||
    (units.kind === "pool"
      ? unitsOf(picked.length, units.unitSize) !== input.units
      : picked.length > 0) ||
    chosen === undefined ||
    terms === undefined ||
    claim === null
  ) {
    refuse("claim_assignment_invalid");
  }

  // both sides' tokens in one indexer read, beside the poster's flags
  const submitted = input.rows.flat();
  const [states, pickedFlags] = await Promise.all([
    readIndexerTokens([...input.picked, ...submitted]),
    readWebTokenFlags(db, row.fromAddress, input.picked),
  ]);
  const unavailable = firstRefusal(input.picked, { states, ...pickedFlags }, row.fromAddress);
  if (unavailable) {
    await refuseAfterRecheck(() => refuseCheck(sender.by, { check: "pick", refusal: unavailable }));
  }

  const claimerStates = submitted.flatMap((tokenId) => states.get(tokenId) ?? []);
  const missing = claimerStates.find((state) => state.kind === "missing");
  if (missing) {
    refuseCheck(sender.by, {
      check: "claimer_token",
      tokenId: missing.tokenId,
      reason: "not_owned",
    });
  }
  // a payment alone gives no objekts, so its rows are empty and fit
  if (
    !validateAssignment(
      scaleWants(postedWants(terms.wants), input.units),
      input.rows,
      foundCopies(states),
    )
  ) {
    refuse("claim_assignment_invalid");
  }

  // locks and live trades are read under the lock, after the account checks
  const unflagged = firstRefusal(
    submitted,
    { states, locked: new Set(), live: new Set() },
    sender.claimer.address,
  );
  if (unflagged) {
    refuseCheck(sender.by, {
      check: "claimer_token",
      tokenId: unflagged.tokenId,
      reason: unflagged.reason,
    });
  }
  return {
    listing: {
      id: row.id,
      fromUserId: row.fromUserId,
      fromAddress: row.fromAddress,
      units,
      picked,
    },
    option: input.option,
    terms,
    options: options.map((each) => tradeOption(each).wants),
    wantIds: wantIdsOf(chosen.wants),
    rows: input.rows,
    units: input.units,
    seen: input.seen,
    states,
    submitted,
    claim,
  };
}

/**
 * The units a buy listing's live and completed trades hold, read in a
 * statement of its own once the caller holds the listing's lock, so it
 * sees every trade a claim or an accept that held the lock before
 * committed: a subquery in the locking statement would read the snapshot
 * taken before it waited.
 */
async function readTakenUnits(tx: WebTx, listingId: string) {
  const [held] = await tx
    .select({ taken: listingTakenUnits(tradeOffers) })
    .from(tradeOffers)
    .where(eq(tradeOffers.id, listingId));
  return held?.taken ?? 0;
}

/**
 * Each option's rows (`options`, read before the lock) with what they still need, read in a
 * statement of its own once the caller holds the listing's lock, as readTakenUnits() is: no claim
 * or completion moves the listing's `updated_at`, so they may have been given more since. A listing
 * without needs can't have changed, so it isn't read again.
 */
async function readNeeds(
  tx: WebTx,
  listingId: string,
  options: TradeWant[][],
): Promise<TradeWant[][]> {
  if (options.flat().every(({ left }) => left === undefined)) return options;
  const rows = await tx.query.tradeListingWants.findMany({
    where: { listingId },
    ...storedWants,
  });
  return options.map((_, option) =>
    rows.flatMap((row) => {
      const want = storedWantSchema.parse(row);
      return row.option !== option || want.kind === "payment" ? [] : [toTradeWant(want)];
    }),
  );
}

/**
 * Whether the user already has a live claim, or a pending offer or counter, from the listing.
 * The offer a counter answers is passed over, since it ends in the same transaction.
 */
async function holdsListingTrade(
  tx: WebTx,
  userId: string,
  listingId: string,
  countered: string | null,
) {
  const [held] = await tx
    .select({ id: tradeOffers.id })
    .from(tradeOfferItems)
    .innerJoin(tradeOffers, eq(tradeOffers.id, tradeOfferItems.offerId))
    .where(
      and(
        eq(tradeOfferItems.listingId, listingId),
        eq(tradeOffers.toUserId, userId),
        inArray(tradeOffers.status, [...openTradeStatuses]),
        countered === null ? undefined : ne(tradeOffers.id, countered),
      ),
    )
    .limit(1);
  return held !== undefined;
}

/**
 * Locks both users' rows `FOR NO KEY UPDATE` (docs/locking.md), refusing a claimer whose account is
 * gone, then rechecks the claim under the listing's lock (recheckClaim()).
 * A claim racing a trade from another listing for the same token is caught by the live-token index
 * on insert.
 */
export async function lockAndRecheck(
  tx: WebTx,
  sender: Extract<ClaimSender, { by: "to" }>,
  preflight: Preflight,
) {
  const users = await lockParties(
    tx,
    [sender.claimer.userId, preflight.listing.fromUserId],
    "no key update",
  );
  if (!users.some((row) => row.id === sender.claimer.userId)) {
    refuse("not_signed_in");
  }
  return recheckClaim(tx, sender, preflight, users);
}

/**
 * Rechecks a claim or a counter once the caller holds both users' rows (`users`, the poster's
 * missing when the listing has none) and, for a counter, the offer it answers: locks the listing
 * row after them (docs/locking.md), behind its status and `updated_at` guard, then repeats every
 * check that could have changed.
 * The poster hears of the claimer's other trade on the listing only as `offer_unavailable`.
 * Returns the claimer's COSMO address as stored, which the trade pins, and the poster's locked row.
 */
export async function recheckClaim(
  tx: WebTx,
  { by, claimer, countered }: ClaimSender,
  { listing, seen, option, options, rows, units, states, submitted }: Preflight,
  users: readonly LockedUser[],
) {
  const linksOf = await readLockedLinks(tx, [claimer.userId, listing.fromUserId]);
  const poster = users.find((row) => row.id === listing.fromUserId);

  const [locked] = await tx
    .select({ id: tradeOffers.id })
    .from(tradeOffers)
    .where(
      and(
        eq(tradeOffers.id, listing.id),
        eq(tradeOffers.status, "open"),
        eq(tradeOffers.updatedAt, seen),
      ),
    )
    .for("no key update");
  // an edit or a drop that committed while this waited leaves no row, and the re-read says which
  if (!locked) {
    const [row] = await listingStatus(tx, listing.id);
    refuse(statusRefusal(row, seen) ?? "listing_updated");
  }

  // the poster's account, ban and link as the lock read them, then the picks
  const posterLinked =
    poster === undefined ? null : { ...poster, cosmoAccounts: linksOf(poster.id) };
  if (posterBlocked(posterLinked, listing.fromAddress)) {
    refuseBlockedPoster(by, posterLinked);
  }
  const picks = listing.picked.map(({ tokenId }) => tokenId);
  // both sides' locks and live trades, judged on the indexer states read before
  const flagsFor = await readSharedTokenFlags(
    tx,
    [...picks, ...submitted],
    [listing.fromAddress, claimer.address],
  );
  const unavailable = firstRefusal(
    picks,
    { states, ...flagsFor(listing.fromAddress) },
    listing.fromAddress,
  );
  if (unavailable) refuseCheck(by, { check: "pick", refusal: unavailable });
  if (
    listing.units.kind === "buy" &&
    units >
      unitsLeft({
        ...listing.units,
        taken: await readTakenUnits(tx, listing.id),
      })
  ) {
    refuse("listing_full");
  }
  // a listing that closes once it has all of an option takes no more than it still needs
  const needs = await readNeeds(tx, listing.id, options);
  if (
    units > listingUnitsLeft(needs, option) ||
    !validateAssignment(scaleWants(needs[option] ?? [], units), rows, foundCopies(states))
  ) {
    refuse("listing_full");
  }

  // a claimer whose account is gone holds no link
  const claimerRow = users.find((row) => row.id === claimer.userId);
  if (claimerRow === undefined) {
    refuseCheck(by, { check: "claimer", refusal: unheldRefusal([]) });
  }
  const link = claimerLink(claimerRow, linksOf(claimer.userId), claimer.address);
  if (link.kind === "refused") {
    refuseCheck(by, { check: "claimer", refusal: link.refusal });
  }
  if (await holdsListingTrade(tx, claimer.userId, listing.id, countered)) {
    refuse(by === "to" ? "listing_claim_exists" : "offer_unavailable");
  }

  const token = firstRefusal(submitted, { states, ...flagsFor(claimer.address) }, claimer.address);
  if (token) {
    refuseCheck(by, {
      check: "claimer_token",
      tokenId: token.tokenId,
      reason: token.reason,
    });
  }
  return { toAddress: link.address, poster };
}

/**
 * How a trade from a listing starts: a claim, accepted at once, or an offer
 * waiting for its answer, proposed by `by`, under `parentId` when it counters
 * one.
 */
type TradeStart = { kind: "claim" } | { kind: "offer"; by: TradeSide; parentId: string | null };

/**
 * Creates a trade from the listing between its poster and the claimer and starts its timeline; who
 * hears of it is the caller's to decide.
 * The poster's items keep the listing's id, their payment included, so a trade from a buy listing
 * still finds it, and on a listing that closes once it has everything it asks for the claimer's
 * tokens keep the want row each is for, which is how the listing knows what it still needs.
 * A claim starts accepted with its items live; an offer starts pending, reserving nothing.
 */
export async function insertTrade(
  tx: WebTx,
  claimerId: string,
  { listing, option, terms, wantIds, rows, units, submitted, states, claim }: Preflight,
  toAddress: string,
  start: TradeStart,
) {
  const offer = start.kind === "offer";
  const [trade] = await tx
    .insert(tradeOffers)
    .values({
      kind: "trade",
      fromUserId: listing.fromUserId,
      toUserId: claimerId,
      fromAddress: listing.fromAddress,
      toAddress,
      listingOption: option,
      // a buy listing has no pool, so its trades count the units they fill
      units: listing.units.kind === "buy" ? units : null,
      // what its payment may arrive by, as the listing said when claimed
      paymentMethods: terms.payment?.methods ?? [],
      ...(offer
        ? {
            status: "pending",
            proposedBy: start.by,
            parentId: start.parentId,
            expiresAt: sql`now() + make_interval(secs => ${OFFER_WINDOW / 1000})`,
          }
        : {
            status: "accepted",
            acceptedAt: sql`now()`,
            deadlineAt: sql`now() + make_interval(secs => ${CLAIM_WINDOW / 1000})`,
          }),
    })
    .returning({ id: tradeOffers.id });
  if (!trade) throw new Error("Trade insert returned no row");

  // a buy listing's poster gives only the payment
  if (listing.picked.length > 0) {
    await refuseLiveClash(
      tx.insert(tradeOfferItems).values(
        listing.picked.map(
          ({ tokenId, attributes }) =>
            ({
              offerId: trade.id,
              listingId: listing.id,
              sender: "from",
              kind: "objekt",
              live: !offer,
              tokenId,
              ...attributes,
            }) satisfies NewTradeOfferItem,
        ),
      ),
      "listing_pick_unavailable",
    );
  }
  // a sale's claimer gives no objekts
  if (submitted.length > 0) {
    await refuseLiveClash(
      tx.insert(tradeOfferItems).values(
        rows.flatMap((tokenIds, row) =>
          tokenIds.flatMap((tokenId) => {
            const state = states.get(tokenId);
            return state?.kind === "found"
              ? [
                  {
                    offerId: trade.id,
                    sender: "to",
                    kind: "objekt",
                    live: !offer,
                    tokenId,
                    wantId: wantIds[row],
                    ...state.attributes,
                  } satisfies NewTradeOfferItem,
                ]
              : [];
          }),
        ),
      ),
      "claim_token_unavailable",
    );
  }
  if (claim.payment !== null) {
    await tx.insert(tradeOfferItems).values({
      offerId: trade.id,
      listingId: claim.payment.sender === "from" ? listing.id : null,
      sender: claim.payment.sender,
      kind: "payment",
      live: false,
      amount: toNumeric(claim.payment.amount * units),
      currency: claim.payment.currency,
    } satisfies NewTradeOfferItem);
  }
  await insertTradeEvent(tx, trade.id, {
    type: offer ? "offered" : "accepted",
  });
  return trade.id;
}

/**
 * Writes a claim's trade (insertTrade()), a pending offer when claimTerms() made it one, and tells
 * the poster. Returns the trade's id and whether it waits for the poster.
 */
export async function insertClaim(
  tx: WebTx,
  actor: ListingActor,
  preflight: Preflight,
  { toAddress, poster }: Awaited<ReturnType<typeof recheckClaim>>,
) {
  const pending = preflight.claim.kind === "offer";
  const tradeId = await insertTrade(
    tx,
    actor.userId,
    preflight,
    toAddress,
    pending ? { kind: "offer", by: "to", parentId: null } : { kind: "claim" },
  );
  await notifyUsers(tx, poster ? [poster] : [], {
    type: pending ? "offer_received" : "listing_claimed",
    offerId: tradeId,
    actorId: actor.userId,
    tokenId: null,
  });
  return { tradeId, pending };
}

/**
 * Refuses a counter that changes nothing against the locked offer it answers (counterDiff()).
 * An edit would have ended an offer that no longer takes a whole number of the listing's units.
 */
export function refuseUnchangedCounter(
  trade: LockedTrade,
  { listing, units, submitted, claim }: Preflight,
) {
  const offer = storedOfferTerms(trade, listing.units);
  if (offer === null) {
    throw new Error(`offer ${trade.id} takes no whole number of units`);
  }
  if (
    counterDiff(offer, {
      units,
      picks: listing.picked.map(({ tokenId }) => tokenId),
      given: submitted,
      amount: claim.payment?.amount ?? null,
    }) === null
  ) {
    refuse("counter_unchanged");
  }
}

/**
 * What accepting an offer on a listing judges it against, read before the
 * transaction: the listing's units and options, each with its want
 * rows, their ids (wantIdsOf()) and payment. Only an edit changes them, and
 * an edit turns the listing's pending offers stale after locking them, so
 * these still hold once the accept has locked the offer and found it
 * pending. What the rows still need is read again under the lock
 * (readNeeds()).
 */
export async function readListingTerms(listingId: string) {
  const row = await db.query.tradeOffers.findFirst({
    where: { id: listingId, kind: "listing" },
    columns: {
      id: true,
      unitSize: true,
      maxUnits: true,
      paymentSide: true,
      paymentMethods: true,
      offers: true,
    },
    with: { wants: storedWants },
  });
  if (!row) refuse("listing_closed");
  const options = listingOptions(row, row.wants);
  return {
    units: listingUnits(row),
    options: options.map(tradeOption),
    wantIds: options.map(({ wants }) => wantIdsOf(wants)),
  };
}

/**
 * Re-judges an offer on a listing that `accepter` is accepting, under the users' and the offer's
 * locks, as a claim would be judged: locks the listing row `FOR NO KEY UPDATE` while it's still
 * open, after the offer (docs/locking.md), then refuses as offerRefusal() decides for the accepter,
 * the order the listing page shows.
 * The indexer states of both sides' tokens come from before the transaction.
 * Returns the claimer's tokens by the want row they fill now, for the rows with needs, since a trade
 * accepted meanwhile may have given an "any of" row the collection it was sent for.
 */
export async function recheckListingOffer(
  tx: WebTx,
  accepter: TradeSide,
  trade: LockedTrade,
  users: readonly LockedUser[],
  terms: Awaited<ReturnType<typeof readListingTerms>>,
  tokens: ReadonlyMap<number, TokenState>,
) {
  const [offered] = tradeListings(trade.items);
  if (offered === undefined) {
    throw new Error(`trade ${trade.id} has no listing`);
  }
  /**
   * trade_offers_trade_chk pins the claimer's address and
   * trade_offers_pending_chk an expiry, and every write of a trade from a
   * listing records the option it gives
   */
  if (trade.toAddress === null || trade.expiresAt === null || trade.listingOption === null) {
    throw new Error(`offer ${trade.id} has no claimer address, expiry or option`);
  }
  const [listingId, picks] = offered;
  const [listing] = await tx
    .select({ id: tradeOffers.id })
    .from(tradeOffers)
    .where(and(eq(tradeOffers.id, listingId), eq(tradeOffers.status, "open")))
    .for("no key update");
  if (!listing) refuse("listing_closed");

  const pool = await tx
    .select({ tokenId: tradeOfferItems.tokenId })
    .from(tradeOfferItems)
    .where(
      and(
        eq(tradeOfferItems.offerId, listingId),
        inArray(tradeOfferItems.tokenId, picks),
        isNull(tradeOfferItems.leftAt),
      ),
    );
  const given = trade.items.flatMap((item) =>
    item.sender === "to" && item.tokenId !== null ? [item.tokenId] : [],
  );
  // what the options still need, once this holds the listing
  const needs = await readNeeds(
    tx,
    listingId,
    terms.options.map(({ wants }) => wants),
  );
  const options = terms.options.map((option, index) => ({
    ...option,
    wants: needs[index] ?? option.wants,
  }));
  const linksOf = await readLockedLinks(tx, [trade.fromUserId, trade.toUserId]);
  const flagsFor = await readSharedTokenFlags(
    tx,
    [...picks, ...given],
    [trade.fromAddress, trade.toAddress],
  );
  /**
   * lockPartyTrade refused the accepter's own ban, so their refusal judges their link; the other
   * party's ban reads only as their account stopping the offer
   */
  const poster = users.find((row) => row.id === trade.fromUserId);
  const claimer = users.find((row) => row.id === trade.toUserId);
  const refusal = offerRefusal(
    accepter,
    {
      expiresAt: trade.expiresAt,
      option: trade.listingOption,
      picks,
      units: trade.units,
      given,
      payment: tradePayment(trade.items),
    },
    {
      fromAddress: trade.fromAddress,
      pool: new Set(pool.flatMap((item) => item.tokenId ?? [])),
      units:
        terms.units.kind === "buy"
          ? { ...terms.units, taken: await readTakenUnits(tx, listingId) }
          : terms.units,
      options,
      posterRefusal: posterRefusal(
        poster === undefined ? null : { ...poster, cosmoAccounts: linksOf(poster.id) },
        trade.fromAddress,
      ),
    },
    {
      address: trade.toAddress,
      refusal: claimerRefusal(
        claimer === undefined ? null : { ...claimer, cosmoAccounts: linksOf(claimer.id) },
        trade.toAddress,
      ),
    },
    {
      states: tokens,
      poster: flagsFor(trade.fromAddress),
      claimer: flagsFor(trade.toAddress),
    },
    trade.now,
  );
  if (refusal) throw offerRefusalError(refusal);

  const units = offerUnits({ picks, units: trade.units }, terms.units);
  if (units === null) {
    throw new Error(`offer ${trade.id} takes no whole number of units`);
  }
  const wantIds = terms.wantIds[trade.listingOption] ?? [];
  return allocate(
    scaleWants(options[trade.listingOption]?.wants ?? [], units),
    [...foundCopies(tokens)].flatMap(([tokenId, copy]) =>
      given.includes(tokenId) ? [{ tokenId, ...copy }] : [],
    ),
  ).flatMap(({ tokenIds }, row) => {
    const wantId = wantIds[row] ?? null;
    return wantId === null ? [] : [{ wantId, tokenIds }];
  });
}
