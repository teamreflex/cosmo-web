import {
  type OfferCloser,
  offerClosers,
  type PaymentMethod,
  type ReportStatus,
  type TradeEvent,
  type TradeSide,
} from "@apollo/database/web/types";
import type { SerialPick } from "@apollo/trades/holdings";
import {
  type NextStep,
  owedAtDeadline,
  type TradePart,
  type TradeParts,
  type TradeState,
} from "@apollo/trades/lifecycle";
import type { PaymentItem } from "@apollo/trades/payment";
import type { PaymentStatus, TradeItemStatus } from "@apollo/trades/transfers";
import { addr } from "@apollo/util";
import type { z } from "zod";
import type { PublicUser } from "./auth";
import type { FeedbackRep, TradeFeedbackView } from "./feedback";
import type { Objekt } from "./objekt-conversion";
import type { myTradesCursorSchema } from "./schema/trades";
import type { ListingFeedItem, OfferTerms } from "./trade-listings";

/**
 * One side of a trade. All are null once the side's account is deleted,
 * since its pinned address may since belong to someone else. Otherwise the
 * username and the rating are those of the pinned address, the rating null
 * before its first visible one.
 */
export type TradeParty = TradePartyName & { rep: FeedbackRep | null };

// a side as lists that don't show ratings name it
export type TradePartyName = {
  user: PublicUser | null;
  cosmoUsername: string | null;
};

/**
 * An objekt a trade names, with its serial and collection from the indexer,
 * or null when the indexer doesn't know them.
 */
export type TradeNamedItem = {
  tokenId: number | null;
  slug: string | null;
  serial: number | null;
  isReprint: boolean;
  collection: Objekt.Collection | null;
};

// an objekt item as the trade page shows it
export type TradeItemView = TradeNamedItem & {
  id: number;
  // its position in the trade's `state.items`, which item events name
  index: number;
  sender: TradeSide;
  transferredAt: Date | null;
  txHash: string | null;
  // its sender locked it in Apollo while it's still owed, which COSMO ignores
  locked: boolean;
  status: TradeItemStatus;
  // another copy its receiver accepted in place of the pinned token
  substitute: TradeSubstitute | null;
};

/**
 * Where another copy of an objekt came from: the item's sender's pinned
 * address, an address someone linked on Apollo, or one nobody did.
 */
export type SubstituteSource =
  { kind: "sender" } | { kind: "known"; username: string } | { kind: "unknown"; address: string };

export function substituteSource(
  from: string,
  senderAddress: string | null,
  known: ReadonlyMap<string, { username: string }>,
): SubstituteSource {
  const address = addr(from);
  if (senderAddress !== null && address === addr(senderAddress)) {
    return { kind: "sender" };
  }
  const account = known.get(address);
  return account === undefined
    ? { kind: "unknown", address }
    : { kind: "known", username: account.username };
}

// another copy its receiver accepted in place of an objekt
export type TradeSubstitute = {
  tokenId: number;
  serial: number | null;
  isReprint: boolean;
  from: SubstituteSource;
};

/**
 * A drained transfer of another copy of an objekt's collection to its
 * receiver, which they could accept in its place.
 */
export type SubstituteCandidate = TradeSubstitute & { hash: string; at: Date };

/**
 * A trade's payment as its page shows it: the stored item (PaymentItem),
 * its amount for every unit the trade took, and where it stands as the
 * trade's status reads it (PaymentStatus).
 */
export type TradePaymentView = PaymentItem & { status: PaymentStatus };

/**
 * The dispute that froze a disputed trade: when it was opened, and by a
 * party with their reason, or by staff banning one.
 */
export type TradeDispute = {
  at: Date;
  event: Extract<TradeEvent, { type: "disputed" }>;
};

// whether a ban, an account deletion or the listing closing ended an offer, rather than a party
export function isOfferCloser(by: TradeSide | OfferCloser): by is OfferCloser {
  return offerClosers.some((closer) => closer === by);
}

// what closed an offer when a ban, an account deletion or its listing closing ended it, rather than a party
export function offerCloser(event: TradeEvent | null): OfferCloser | null {
  return (event?.type === "declined" || event?.type === "withdrawn") && isOfferCloser(event.by)
    ? event.by
    : null;
}

/**
 * Where a trade is.
 * An offer is on its `offer` stage until the side that didn't propose it accepts it, with what
 * closed it when a ban, an account deletion or its listing closing did rather than a party, and,
 * once countered, the counter (OfferCounter).
 * Anything accepted is on its `trade` stage, `proposedBy` null for a claim, where `deadlinePassed`
 * says the deadline has passed the drain's watermark, so the parties can no longer act.
 */
export type TradeStage =
  | {
      stage: "offer";
      proposedBy: TradeSide;
      expiresAt: Date;
      closer: OfferCloser | null;
      counter: OfferCounter | null;
    }
  | {
      stage: "trade";
      proposedBy: TradeSide | null;
      deadlineAt: Date;
      deadlinePassed: boolean;
    };

/**
 * The counter that ended an offer.
 * On a listing `terms` holds both offers' terms as counterDiff() compares them, read against the
 * listing's units now; it is null for a direct offer, whose counter swaps sides, and once an edit
 * has changed the units so that either no longer divides into them.
 */
export type OfferCounter = {
  id: string;
  pending: boolean;
  items: TradeNamedItem[];
  terms: { offer: OfferTerms; counter: OfferTerms } | null;
};

/**
 * The offer a counter answers: its id, and whether it was a first offer or itself a counter.
 */
export type CounterParent = { id: string; kind: "offer" | "counter" };

// whether a trade is a first offer (or a claim) or a counter, which its copy names it as
export function offerKind(trade: { parent: CounterParent | null }) {
  return trade.parent === null ? "offer" : "counter";
}

/**
 * A trade as its page shows it.
 * `items` are its objekts and `payment` its payment, if any, with `paymentMethods` the methods its
 * listing accepts, which the payment's recipient confirms one of.
 * `parts` is what each side does (tradeParts()).
 * `parent` is the offer a counter answers, null for a first offer or a claim.
 * `feedback` is where the viewer's feedback stands, `none` for staff.
 */
export type TradeView = TradeStage & {
  id: string;
  payment: TradePaymentView | null;
  paymentMethods: PaymentMethod[];
  state: TradeState;
  parts: TradeParts;
  endedAt: Date | null;
  dispute: TradeDispute | null;
  listingId: string | null;
  parent: CounterParent | null;
  parties: Record<TradeSide, TradeParty>;
  items: TradeItemView[];
  events: { id: number; createdAt: Date; event: TradeEvent }[];
  feedback: TradeFeedbackView;
};

// what a trade still owed when its deadline disputed it (owedAtDeadline())
export function tradeOwedAtDeadline({ items, payment }: TradeView, disputedAt: Date) {
  return owedAtDeadline(
    [
      ...items.map((item) => ({ kind: "objekt" as const, doneAt: item.transferredAt })),
      ...(payment === null
        ? []
        : [
            {
              kind: "payment" as const,
              doneAt: payment.progress.stage === "confirmed" ? payment.progress.at : null,
            },
          ]),
    ],
    disputedAt,
  );
}

/**
 * Who is looking at a trade: one of its parties, or staff reading it, with
 * the dispute report it is under, if any, and the open report they write
 * to its chat under, if any.
 */
export type TradeViewer =
  | { kind: "party"; side: TradeSide }
  | {
      kind: "staff";
      report: { id: string; status: ReportStatus } | null;
      chatReportId: string | null;
    };

// the My trades tabs that list trades: live trades, and those that have ended
export const myTradesTabs = ["active", "finished"] as const;
export type MyTradesTab = (typeof myTradesTabs)[number];

// every My trades tab: the trade tabs, then the viewer's open listings
export const myTradesPageTabs = [...myTradesTabs, "listings"] as const;
export type MyTradesPageTab = (typeof myTradesPageTabs)[number];

/**
 * One side of a trade in a My trades row: the objekts it sends, as the
 * Listings feed shows an offered side, how many the drain has seen, and
 * what it does (TradePart) with the payment it sends, if any.
 */
export type MyTradeSide = {
  items: ListingFeedItem[];
  sent: number;
} & (
  | { part: "send"; payment: null }
  | {
      part: Exclude<TradePart, "send">;
      payment: PaymentItem;
    }
);

/**
 * A trade as My trades lists it, from the viewer's side. `dueAt` is an
 * accepted trade's deadline, or until then the offer's expiry. `nextStep`
 * is what the viewer has to do next (nextStep()), null when nothing.
 * `closer` says what ended the offer when a ban, an account
 * deletion or its listing closing did, rather than a party.
 */
export type MyTradeRow = {
  id: string;
  state: TradeState;
  dueAt: Date;
  dispute: TradeDispute | null;
  closer: OfferCloser | null;
  endedAt: Date | null;
  listingId: string | null;
  counterparty: TradePartyName;
  // the username of the viewer's own account their side is pinned to, null when it has none
  account: string | null;
  send: MyTradeSide;
  get: MyTradeSide;
  nextStep: NextStep | null;
};

export type MyTradesCursor = z.infer<typeof myTradesCursorSchema>;

/**
 * A page of My trades; either tab pages on until `nextCursor` is undefined.
 */
export type MyTradesPage = {
  rows: MyTradeRow[];
  nextCursor: MyTradesCursor | undefined;
};

// the copy of each collection one account would trade, by slug, null when it has none it can offer
type AccountSerials = Record<string, SerialPick | null>;

/**
 * One of the other party's accounts a direct offer can take copies from,
 * with its copies.
 */
export type OfferAccountSerials = {
  address: string;
  username: string;
  serials: AccountSerials;
};

/**
 * The copies a direct offer would trade: `give` from the caller's chosen
 * account, and `get` from each account of the other party's it can take
 * from, primary first, none when they link none. An offer takes every
 * `get` copy from one of those accounts.
 */
export type OfferSerials = {
  give: AccountSerials;
  get: OfferAccountSerials[];
};
