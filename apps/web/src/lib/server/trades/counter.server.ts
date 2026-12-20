import type { TradeOfferStatus, TradeSide } from "@apollo/database/web/types";
import {
  allocate,
  fitsWant,
  type InventoryObjekt,
  scaleWants,
} from "@apollo/trades/allocate";
import { tradeListingId } from "@apollo/trades/lifecycle";
import { isEqual } from "@apollo/util";
import {
  type CounterContext,
  listingAt,
  type ListingPick,
  storedOfferTerms,
  tradeOption,
} from "../../universal/trade-listings";
import { db } from "../db";
import { readCandidateSide, readPublicListing } from "./detail.server";
import { readIndexed } from "./feed.server";
import {
  readIndexerTokens,
  type TokenState,
  unusableTokens,
} from "./holdings.server";
import { refuseTrade } from "./trade.server";

/**
 * Whether the caller, one of the offer's two parties, may counter it: only a pending offer on a
 * listing (a direct one is countered from Trade Matches) that the other party proposed and whose
 * claimer's account still exists.
 * Returns the caller's side, the listing and option the offer gives, and the claimer with their
 * pinned account.
 */
export function counterableOffer(
  userId: string,
  tradeId: string,
  offer: {
    status: TradeOfferStatus;
    proposedBy: TradeSide | null;
    fromUserId: string | null;
    toUserId: string | null;
    toAddress: string | null;
    listingId: string | null;
    listingOption: number | null;
  },
) {
  if (
    offer.listingId === null ||
    offer.toUserId === null ||
    offer.toAddress === null
  ) {
    refuseTrade("offer_unavailable");
  }
  // every write of a trade from a listing records the option it gives
  if (offer.listingOption === null) {
    throw new Error(`offer ${tradeId} has no listing option`);
  }
  const by: TradeSide = offer.fromUserId === userId ? "from" : "to";
  if (offer.status !== "pending" || offer.proposedBy === by) {
    refuseTrade("trade_status_changed");
  }
  return {
    by,
    listingId: offer.listingId,
    option: offer.listingOption,
    claimer: { userId: offer.toUserId, address: offer.toAddress },
  };
}

/**
 * What the counter sheet starts from for a pending offer on a listing (CounterContext), for the
 * party it waits on (counterableOffer()), always read at the claimer's pinned account.
 * The poster learns which of the claimer's objekts can't be traded, never why, and nothing of the
 * claimer's locks outside the option's want rows.
 */
export async function readCounterContext(
  userId: string,
  tradeId: string,
): Promise<CounterContext> {
  const trade = await db.query.tradeOffers.findFirst({
    where: {
      id: tradeId,
      kind: "trade",
      OR: [{ fromUserId: userId }, { toUserId: userId }],
    },
    columns: {
      status: true,
      fromUserId: true,
      toUserId: true,
      toAddress: true,
      proposedBy: true,
      listingOption: true,
      units: true,
    },
    with: { items: { orderBy: { id: "asc" } } },
  });
  if (!trade) refuseTrade("trade_not_found");
  const {
    by,
    listingId,
    option: optionIndex,
    claimer: { address },
  } = counterableOffer(userId, tradeId, {
    ...trade,
    listingId: tradeListingId(trade.items),
  });
  const read = await readPublicListing(listingId);
  if (read === null || read.listing.state.status !== "open") {
    refuseTrade("listing_closed");
  }
  // an edit that changes the options or units turns the offer stale first
  const listing = listingAt(read.listing, optionIndex);
  const terms = storedOfferTerms(trade, listing.units);
  if (terms === null) {
    throw new Error(`offer ${tradeId} takes no whole number of units`);
  }
  const { wants } = tradeOption(listing);

  // the claimer's objekts as the indexer has them now, beside their locks and live tokens
  const offered = trade.items.flatMap((item) =>
    item.sender === "to" &&
    item.kind === "objekt" &&
    item.tokenId !== null &&
    item.slug !== null
      ? [{ tokenId: item.tokenId, slug: item.slug }]
      : [],
  );
  const [indexed, unusable] = await Promise.all([
    readIndexed(
      [...new Set(offered.map((item) => item.slug))],
      offered.map((item) => item.tokenId),
    ),
    unusableTokens(address, wants),
  ]);
  const [option] = await readCandidateSide(
    address,
    [listing],
    listing.units.kind === "pool"
      ? {
          ...listing.units,
          free: listing.items.filter(
            (item) => item.availability.kind === "free",
          ).length,
        }
      : listing.units,
    unusable,
  );
  if (option === undefined) {
    throw new Error(`no candidate side for offer ${tradeId}`);
  }
  // the live side is every live token among the rows' collections, so keep the claimer's own
  const flagged = [...new Set([...unusable.locked, ...unusable.live])];
  const held =
    flagged.length === 0
      ? new Map<number, TokenState>()
      : await readIndexerTokens(flagged);

  // the claimer's tokens go to the rows afresh, since the trade doesn't store which each was for
  const tokens = terms.given.flatMap((tokenId): InventoryObjekt[] => {
    const state = indexed.states.get(tokenId);
    return state?.kind === "found" ? [{ tokenId, ...state.attributes }] : [];
  });
  const picked = allocate(scaleWants(wants, terms.units), tokens).map((row) =>
    row.tokenIds.flatMap((tokenId): ListingPick[] => {
      const state = indexed.states.get(tokenId);
      const collection =
        state?.kind === "found"
          ? indexed.collections.get(state.attributes.slug)
          : undefined;
      return state?.kind === "found" && collection !== undefined
        ? [
            {
              tokenId,
              serial: state.serial,
              attributes: state.attributes,
              collection,
            },
          ]
        : [];
    }),
  );

  return {
    by,
    listing,
    claimer: {
      address,
      option,
      unusable: [
        ...new Set([
          ...flagged.filter((tokenId) => {
            const state = held.get(tokenId);
            return (
              state?.kind === "found" &&
              isEqual(state.owner, address) &&
              wants.some((want) => fitsWant(want, state.attributes))
            );
          }),
          ...terms.given.filter((tokenId) => {
            const state = indexed.states.get(tokenId);
            return (
              state?.kind === "found" &&
              (!isEqual(state.owner, address) || !state.transferable)
            );
          }),
        ]),
      ],
    },
    offer: {
      units: terms.units,
      offered: [...terms.picks],
      picked,
      amount: terms.amount,
    },
  };
}
