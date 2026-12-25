import {
  type ListingOfferMode,
  type ListingStatus,
  type LiveTradeStatus,
  type OpenTradeStatus,
  openTradeStatuses,
  type TradeCanceller,
  type TradeItemKind,
  type TradeOffer,
  type TradeOfferItem,
  type TradeSide,
  type TradeStatus,
  type TradeWantKind,
} from "@apollo/database/web/types";
import type { ListingPayment, PaymentStage, TradePayment } from "./payment";

export type TradeItemState =
  | { kind: "objekt"; sender: TradeSide; transferred: boolean }
  /**
   * A payment marked paid has only its sender's word that they paid, which
   * settles nothing: only the recipient's confirmation does.
   */
  | { kind: "payment"; sender: TradeSide; stage: PaymentStage };

/**
 * A trade's status and what each of its items has done, which is all a transition needs.
 * A pending offer carries the side that proposed it, and either side may propose one (tradeState()
 * says which shapes a row may take).
 * A live trade carries the side asking the other to agree to cancel it, and a cancelled trade who
 * cancelled it, matching the table's checks.
 */
export type TradeState = (
  | { status: "pending"; proposedBy: TradeSide }
  | { status: LiveTradeStatus; cancelRequest: TradeSide | null }
  | { status: "cancelled"; cancelledBy: TradeCanceller }
  | {
      status: Exclude<TradeStatus, "pending" | LiveTradeStatus | "cancelled">;
    }
) & { items: readonly TradeItemState[] };

/**
 * Party events carry the side acting. Item events name the item by its index
 * in `items`. The rest come from the drain, the timers or staff.
 */
export type TradeEvent =
  // the side that didn't propose a pending offer answers it
  | { type: "accept"; by: TradeSide }
  | { type: "decline"; by: TradeSide }
  | { type: "counter"; by: TradeSide }
  // the proposer takes back a pending offer
  | { type: "withdraw"; by: TradeSide }
  // the drain saw a token reach its receiver
  | { type: "transfer"; item: number }
  // the item's receiver accepted another copy of its collection that reached them
  | { type: "accept_substitute"; item: number; by: TradeSide }
  // the payment's sender says they paid it
  | { type: "mark_paid"; item: number; by: TradeSide }
  // the payment's recipient says it arrived
  | { type: "confirm_payment"; item: number; by: TradeSide }
  | { type: "cancel"; by: TradeSide }
  // a party asks the other to agree to cancel, where it can't cancel alone
  | { type: "request_cancel"; by: TradeSide }
  // the side that asked takes it back
  | { type: "withdraw_cancel"; by: TradeSide }
  // the other side keeps the trade going, or agrees, which cancels it
  | { type: "decline_cancel"; by: TradeSide }
  | { type: "agree_cancel"; by: TradeSide }
  // a party opens a dispute, or a ban freezes the trade as staff
  | { type: "dispute"; by: TradeSide | "staff" }
  // the deadline passed the drain's watermark
  | { type: "time_out" }
  | { type: "staff_complete" }
  | { type: "staff_cancel" }
  /**
   * Staff gave a disputed trade a new deadline, which unfreezes it, or
   * completes it when everything already arrived.
   */
  | { type: "staff_extend" };

export type TransitionRefusal =
  // the event can't happen in the trade's current status
  | "wrong_status"
  // the side acting can't take this action
  | "wrong_party"
  // a token arrived or a payment was confirmed, so cancelling needs a dispute
  | "already_started"
  // the side cancelling is owed a payment not yet confirmed, so only a dispute or the deadline ends it
  | "payment_due"
  // the item already did what the event says
  | "already_done"
  // the item doesn't exist or is the wrong kind for the event
  | "no_such_item"
  // the side asking to cancel could cancel alone
  | "cancel_not_needed"
  // a request to cancel is already waiting on an answer
  | "cancel_requested"
  // there's no request to cancel to answer or take back
  | "no_cancel_request";

export type TransitionResult =
  { ok: true; trade: TradeState } | { ok: false; reason: TransitionRefusal };

const refuse = (reason: TransitionRefusal): TransitionResult => ({
  ok: false,
  reason,
});

/**
 * Move a trade through its lifecycle, or say why the event can't happen.
 *
 * An offer starts pending: the side that didn't propose it accepts, declines or counters it, and
 * the proposer may withdraw it. A listing claim starts accepted.
 * Once accepted, either party may cancel alone only while nothing has been sent or confirmed and
 * they aren't owed a payment; otherwise, and once disputed, a party asks the other to agree to
 * cancel. A dispute freezes the deadline.
 * Transfers and confirmations are still recorded while disputed, but only staff complete or extend
 * a disputed trade.
 * An accepted trade completes once every token has arrived and every payment is confirmed, which an
 * extend checks too.
 */
export function transition(trade: TradeState, event: TradeEvent): TransitionResult {
  switch (event.type) {
    case "accept":
    case "decline":
    case "counter":
    case "withdraw":
      return answerOffer(trade, event);
    case "transfer":
    case "accept_substitute":
    case "mark_paid":
    case "confirm_payment":
      return updateItem(trade, event);
    case "cancel":
    case "dispute":
    case "time_out":
      return endEarly(trade, event);
    case "request_cancel":
    case "withdraw_cancel":
    case "decline_cancel":
    case "agree_cancel":
      return askToCancel(trade, event);
    case "staff_complete":
    case "staff_cancel":
    case "staff_extend":
      return resolveAsStaff(trade, event);
  }
}

export type PartyActionRefusal =
  | TransitionRefusal
  | "deadline_passed"
  // a token reached its receiver and the drain hasn't recorded it yet
  | "transfer_pending";

/**
 * A party acting on a live trade, judged with what the trade's row doesn't hold: whether its deadline has passed the drain's watermark, and whether a token has reached its receiver before the drain recorded it. A trade that moved on is refused first, then one past its deadline, then a cancel once anything has started. Asking to cancel, or agreeing, waits while a token is on its way into the drain, which is about to clear any request. A disputed trade's clock is stopped, so its caller passes the deadline as not passed.
 */
export function partyAction(
  trade: TradeState,
  event: PartyEvent,
  facts: PartyFacts,
): { ok: true; trade: TradeState } | { ok: false; reason: PartyActionRefusal } {
  const result = transition(trade, event);
  if (!result.ok && result.reason === "wrong_status") return result;
  if (facts.deadlinePassed) return { ok: false, reason: "deadline_passed" };
  if (result.ok && event.type === "cancel" && facts.arrived) {
    return refuse("already_started");
  }
  if ((event.type === "request_cancel" || event.type === "agree_cancel") && facts.arrived) {
    return { ok: false, reason: "transfer_pending" };
  }
  return result;
}

export type PartyEvent = Extract<
  TradeEvent,
  {
    type:
      | "cancel"
      | "request_cancel"
      | "withdraw_cancel"
      | "decline_cancel"
      | "agree_cancel"
      | "dispute"
      | "mark_paid"
      | "confirm_payment"
      | "accept_substitute";
  }
>;

export type PartyFacts = { deadlinePassed: boolean; arrived: boolean };

// whether a trade is accepted or disputed, the statuses that carry a request to cancel
export function isLiveTrade(
  trade: TradeState,
): trade is Extract<TradeState, { status: LiveTradeStatus }> {
  return trade.status === "accepted" || trade.status === "disputed";
}

// the side waiting on the other to agree to cancel a live trade, or null
export function cancelRequestOf(trade: TradeState): TradeSide | null {
  return isLiveTrade(trade) ? trade.cancelRequest : null;
}

// whether a change left a trade live and cleared the request to cancel waiting on it, which an ending does with its status instead
export function cancelRequestCleared(before: TradeState, after: TradeState) {
  return cancelRequestOf(before) !== null && isLiveTrade(after) && after.cancelRequest === null;
}

/**
 * How a party's Cancel ends the trade: at once where it may cancel alone,
 * by asking the other side where it may only ask, or not at all. It never
 * asks while a request is waiting either way.
 */
export function cancelMode(
  trade: TradeState,
  by: TradeSide,
  facts: PartyFacts,
): "now" | "ask" | null {
  if (partyAction(trade, { type: "cancel", by }, facts).ok) return "now";
  if (partyAction(trade, { type: "request_cancel", by }, facts).ok) {
    return "ask";
  }
  return null;
}

type EventOf<TType extends TradeEvent["type"]> = Extract<TradeEvent, { type: TType }>;

/**
 * A party's answer to a pending offer: the side that didn't propose it accepts, declines or
 * counters it, or the proposer withdraws it.
 * Who may answer depends only on who proposed it, so a direct offer, an offer on a listing and a
 * counter to either answer alike.
 */
function answerOffer(
  trade: TradeState,
  event: EventOf<"accept" | "decline" | "counter" | "withdraw">,
): TransitionResult {
  const { from, to } = offerTransition(event.type);
  if (trade.status !== from) return refuse("wrong_status");
  if (event.by !== (event.type === "withdraw" ? trade.proposedBy : otherSide(trade.proposedBy))) {
    return refuse("wrong_party");
  }
  return {
    ok: true,
    trade:
      to === "accepted"
        ? { status: to, cancelRequest: null, items: trade.items }
        : { status: to, items: trade.items },
  };
}

/**
 * A token arriving, an objekt's receiver accepting another copy in its
 * place, a payment's sender marking it paid, or its recipient confirming it
 * arrived. All are still recorded while disputed, and each clears a request
 * to cancel made before it. Marking paid changes no status, and is refused
 * once the payment is confirmed.
 */
function updateItem(
  { status, items }: TradeState,
  event: EventOf<"transfer" | "accept_substitute" | "mark_paid" | "confirm_payment">,
): TransitionResult {
  if (status !== "accepted" && status !== "disputed") {
    return refuse("wrong_status");
  }
  // plain indexing, since `at` would wrap a negative index to the last item
  const item = items[event.item];

  switch (event.type) {
    case "transfer":
      if (item?.kind !== "objekt") return refuse("no_such_item");
      if (item.transferred) return refuse("already_done");
      return settle(status, items.with(event.item, { ...item, transferred: true }));
    case "accept_substitute":
      if (item?.kind !== "objekt") return refuse("no_such_item");
      if (event.by === item.sender) return refuse("wrong_party");
      if (item.transferred) return refuse("already_done");
      return settle(status, items.with(event.item, { ...item, transferred: true }));
    case "mark_paid":
      if (item?.kind !== "payment") return refuse("no_such_item");
      if (event.by !== item.sender) return refuse("wrong_party");
      if (item.stage !== "unpaid") return refuse("already_done");
      return {
        ok: true,
        trade: {
          status,
          cancelRequest: null,
          items: items.with(event.item, { ...item, stage: "marked" }),
        },
      };
    case "confirm_payment":
      if (item?.kind !== "payment") return refuse("no_such_item");
      if (event.by === item.sender) return refuse("wrong_party");
      if (item.stage === "confirmed") return refuse("already_done");
      return settle(status, items.with(event.item, { ...item, stage: "confirmed" }));
  }
}

/**
 * The ways out of an accepted trade before it completes: a party cancels
 * while nobody has acted and they aren't owed an unconfirmed payment, a
 * party disputes, or the deadline passes, which times it out while nobody
 * has acted and otherwise disputes it.
 */
function endEarly(
  trade: TradeState,
  event: EventOf<"cancel" | "dispute" | "time_out">,
): TransitionResult {
  if (trade.status !== "accepted") return refuse("wrong_status");
  const { items, cancelRequest } = trade;

  switch (event.type) {
    case "cancel":
      /**
       * Apollo never sees money move, so a recipient may hold the payment
       * without having confirmed it: cancelling could leave the payer out
       * of pocket. Only the payer may cancel; the recipient disputes.
       */
      if (
        items.some(
          (item) =>
            item.kind === "payment" && item.sender !== event.by && item.stage !== "confirmed",
        )
      ) {
        return refuse("payment_due");
      }
      /**
       * A payer who marked paid says the money left them, so cancelling
       * could leave them out of pocket as well: they dispute instead.
       */
      if (items.some(isDelivered)) return refuse("already_started");
      return {
        ok: true,
        trade: { status: "cancelled", cancelledBy: event.by, items },
      };
    case "dispute":
      /**
       * A party's dispute keeps a waiting request, which the other side
       * may still agree to. A ban's leaves the trade to staff.
       */
      return {
        ok: true,
        trade: {
          status: "disputed",
          cancelRequest: event.by === "staff" ? null : cancelRequest,
          items,
        },
      };
    case "time_out":
      /**
       * Something arrived, or a payment was marked paid, while something is
       * still owed, so a side may be out of pocket: staff decide it, rather
       * than a time out handing the listing back over an objekt or a payment
       * already sent.
       */
      if (items.some(isDelivered)) {
        return {
          ok: true,
          trade: { status: "disputed", cancelRequest, items },
        };
      }
      return { ok: true, trade: { status: "timed_out", items } };
  }
}

/**
 * A party asks the other to agree to cancel a live trade, where it can't
 * cancel alone: it's owed a payment, something has been sent, or the trade
 * is disputed. One request waits at a time. The side that asked may take it
 * back, and the other side keeps the trade going or agrees, which cancels
 * it for both.
 */
function askToCancel(
  trade: TradeState,
  event: EventOf<"request_cancel" | "withdraw_cancel" | "decline_cancel" | "agree_cancel">,
): TransitionResult {
  if (!isLiveTrade(trade)) return refuse("wrong_status");
  const { status, items, cancelRequest } = trade;
  if (event.type === "request_cancel") {
    if (cancelRequest !== null) return refuse("cancel_requested");
    if (status === "accepted" && endEarly(trade, { type: "cancel", by: event.by }).ok) {
      return refuse("cancel_not_needed");
    }
    return { ok: true, trade: { status, cancelRequest: event.by, items } };
  }
  if (cancelRequest === null) return refuse("no_cancel_request");
  // only the side that asked takes it back, and only the other side answers
  if ((cancelRequest === event.by) !== (event.type === "withdraw_cancel")) {
    return refuse("wrong_party");
  }
  return {
    ok: true,
    trade:
      event.type === "agree_cancel"
        ? { status: "cancelled", cancelledBy: "both", items }
        : { status, cancelRequest: null, items },
  };
}

/**
 * Staff complete or extend a disputed trade, and may cancel any live one.
 * An extend settles like a transfer, so a trade whose items all arrived
 * while disputed completes rather than waiting for its new deadline.
 */
function resolveAsStaff(
  { status, items }: TradeState,
  event: EventOf<"staff_complete" | "staff_cancel" | "staff_extend">,
): TransitionResult {
  switch (event.type) {
    case "staff_complete":
      if (status !== "disputed") return refuse("wrong_status");
      return { ok: true, trade: { status: "completed", items } };
    case "staff_cancel":
      if (status !== "accepted" && status !== "disputed") {
        return refuse("wrong_status");
      }
      return {
        ok: true,
        trade: { status: "cancelled", cancelledBy: "staff", items },
      };
    case "staff_extend":
      if (status !== "disputed") return refuse("wrong_status");
      return settle("accepted", items);
  }
}

/**
 * An accepted trade completes once everything is done. A disputed one keeps
 * its status, since staff resolve it. Either way a request to cancel made
 * before the change is cleared.
 */
function settle(status: LiveTradeStatus, items: readonly TradeItemState[]): TransitionResult {
  return {
    ok: true,
    trade:
      status === "accepted" && items.every(isDone)
        ? { status: "completed", items }
        : { status, cancelRequest: null, items },
  };
}

/**
 * Whether a token arrived or a payment's recipient confirmed it: a payment
 * is owed until it is confirmed.
 */
export function isDone(item: TradeItemState) {
  return item.kind === "objekt" ? item.transferred : item.stage === "confirmed";
}

/**
 * Whether the item's sender has acted, as the deadline and a cancel judge
 * it: a token arrived, or a payment was confirmed or marked paid.
 * Completing goes by isDone(), which doesn't count the mark.
 */
export function isDelivered(item: TradeItemState) {
  return item.kind === "payment" ? item.stage !== "unpaid" : isDone(item);
}

/**
 * What a trade still owed when its deadline disputed it, as the dispute
 * words it: objekts that hadn't arrived, a payment its recipient hadn't
 * confirmed (a paid mark owed it still), or both. A trade without a payment
 * reads as owing objekts.
 */
export type DeadlineOwed = "objekts" | "payment" | "both";

/**
 * What the items owed at `disputedAt`. `doneAt` is when a token arrived or a
 * payment was confirmed, so the reason stays the same when that happens
 * during the dispute.
 */
export function owedAtDeadline(
  items: readonly { kind: TradeItemKind; doneAt: Date | null }[],
  disputedAt: Date,
): DeadlineOwed {
  const owed = (kind: TradeItemKind) =>
    items.some((item) => item.kind === kind && (item.doneAt === null || item.doneAt > disputedAt));
  const objekts = owed("objekt");
  const payment = owed("payment");
  if (objekts && payment) return "both";
  return payment ? "payment" : "objekts";
}

/**
 * The sides with a token that hasn't arrived or a payment neither marked
 * paid nor confirmed, `from` first.
 */
function owingSides(items: readonly TradeItemState[]): TradeSide[] {
  const owes = (side: TradeSide) =>
    items.some((item) => item.sender === side && !isDelivered(item));
  return (["from", "to"] as const).filter(owes);
}

/**
 * The side that did everything it owed, its payment marked paid counting,
 * while the other side still owes, which a dispute at the deadline names
 * as its reporter. Null when both sides still owe something, or neither
 * does.
 */
export function waitingSide(items: readonly TradeItemState[]): TradeSide | null {
  const [owing, ...rest] = owingSides(items);
  return owing !== undefined && rest.length === 0 ? otherSide(owing) : null;
}

// the trade's other side, who receives what this side sends
export function otherSide(side: TradeSide): TradeSide {
  return side === "from" ? "to" : "from";
}

/**
 * The user who proposed a trade that started as an offer, or null once
 * their account is gone. Throws on a row without a proposer, which only a
 * claim or a listing is (trade_offers_proposed_chk), so callers pass the
 * offers they read as pending.
 */
export function proposerId(row: Pick<TradeOffer, "id" | "fromUserId" | "toUserId" | "proposedBy">) {
  if (row.proposedBy === null) {
    throw new Error(`offer ${row.id} has no proposed_by`);
  }
  return row.proposedBy === "from" ? row.fromUserId : row.toUserId;
}

/**
 * What one side of a trade does: sends objekts (`send`), pays and sends
 * nothing else (`pay`), or sends objekts and pays beside them (`send_pay`).
 * A side without a payment sends objekts.
 */
export type TradePart = "send" | "pay" | "send_pay";

// what each side of a trade does
export type TradeParts = Record<TradeSide, TradePart>;

function tradePart(sends: boolean, pays: boolean): TradePart {
  if (!pays) return "send";
  return sends ? "send_pay" : "pay";
}

// each side's part (TradePart) in a trade, from its items
export function tradeParts(items: readonly { kind: TradeItemKind; sender: TradeSide }[]) {
  const part = (side: TradeSide) =>
    tradePart(
      items.some((item) => item.kind === "objekt" && item.sender === side),
      items.some((item) => item.kind === "payment" && item.sender === side),
    );
  return { from: part("from"), to: part("to") } satisfies TradeParts;
}

/**
 * Each side's part (TradePart) in the trade one of a listing's options
 * would start, before it exists: the poster sends from a pool listing's
 * pool, and pays when the payment is theirs, alone on a buy listing; the
 * claimer sends the option's objekt rows, and pays when the option asks
 * for the claimer's payment.
 */
export function listingParts(option: {
  units: ListingUnits["kind"];
  paymentSide: TradeSide | null;
  objektWants: number;
}) {
  return {
    from: tradePart(option.units === "pool", option.paymentSide === "from"),
    to: tradePart(option.objektWants > 0, option.paymentSide === "to"),
  } satisfies TradeParts;
}

/**
 * How a listing's claims are counted: a pool listing gives `unitSize` of
 * its pool objekts per unit, and a buy listing, which offers no objekts,
 * pays for up to `maxUnits` units in all.
 */
export type ListingUnits = { kind: "pool"; unitSize: number } | { kind: "buy"; maxUnits: number };

/**
 * A listing's units (ListingUnits) from its row. Throws on a row with
 * neither or both, which only a trade is (trade_offers_unit_size_chk), so
 * callers pass listings.
 */
export function listingUnits(row: Pick<TradeOffer, "id" | "unitSize" | "maxUnits">): ListingUnits {
  if (row.unitSize !== null && row.maxUnits === null) {
    return { kind: "pool", unitSize: row.unitSize };
  }
  if (row.unitSize === null && row.maxUnits !== null) {
    return { kind: "buy", maxUnits: row.maxUnits };
  }
  throw new Error(`listing ${row.id} has no unit`);
}

/**
 * Why an edit can't give a listing the units `next`, or null when it can.
 * A listing with a live or completed trade keeps its kind, pool or buy
 * (`kind_fixed`), because those trades decide how it closes: a completed
 * buy trade would make a pool that runs dry read as filled. A buy listing
 * keeps at least the units its live and completed trades fill (`taken`),
 * and more than the completed ones alone, since one whose completed trades
 * fill it has nothing left to buy and would never close (`units_taken`).
 */
export function editUnitsRefusal(
  next: ListingUnits,
  held: {
    units: ListingUnits;
    live: boolean;
    completed: boolean;
    taken: number;
    completedUnits: number;
  },
): "kind_fixed" | "units_taken" | null {
  if ((held.live || held.completed) && held.units.kind !== next.kind) {
    return "kind_fixed";
  }
  return next.kind === "buy" && (next.maxUnits < held.taken || next.maxUnits <= held.completedUnits)
    ? "units_taken"
    : null;
}

/**
 * What a side has to do next on a trade: answer a pending offer it didn't
 * propose, or on an accepted trade send the tokens it still owes (`count`
 * of them), then mark paid a payment it sends, or confirm a payment it is
 * owed.
 */
export type NextStep =
  | { kind: "answer" }
  | { kind: "send"; count: number }
  | { kind: "mark_paid" }
  | { kind: "confirm" };

/**
 * The side's next step (NextStep), or null when nothing is asked of it.
 * Once an accepted trade's deadline has passed the drain's watermark none
 * of it counts, so nothing more is asked. Nothing else needs anyone.
 */
export function nextStep(
  state: TradeState,
  side: TradeSide,
  facts: { deadlinePassed: boolean },
): NextStep | null {
  switch (state.status) {
    case "pending":
      return side === state.proposedBy ? null : { kind: "answer" };
    case "accepted": {
      if (facts.deadlinePassed) return null;
      const count = state.items.filter(
        (item) => item.kind === "objekt" && item.sender === side && !item.transferred,
      ).length;
      if (count > 0) return { kind: "send", count };
      const payment = state.items.find((item) => item.kind === "payment");
      if (payment === undefined || payment.stage === "confirmed") return null;
      if (payment.sender !== side) return { kind: "confirm" };
      return payment.stage === "marked" ? null : { kind: "mark_paid" };
    }
    default:
      return null;
  }
}

// whether a trade is still under way: a pending offer, or a live trade
export function isOpenTrade(status: TradeStatus): status is OpenTradeStatus {
  return openTradeStatuses.some((open) => open === status);
}

export type OfferEvent =
  | "accept"
  | "decline"
  | "counter"
  | "withdraw"
  // nobody answered within the offer's 72 hours
  | "expire"
  // an offered token left its holder or turned untransferable
  | "go_stale";

/**
 * Which status each offer event leaves from, always pending, and where it
 * goes. The parties' answers go through transition(), which checks who
 * acts; the timers, the drain, a ban and an account deletion end offers in
 * guarded updates.
 */
const offerTransitions = {
  accept: { from: "pending", to: "accepted" },
  decline: { from: "pending", to: "declined" },
  counter: { from: "pending", to: "countered" },
  withdraw: { from: "pending", to: "withdrawn" },
  expire: { from: "pending", to: "expired" },
  go_stale: { from: "pending", to: "stale" },
} as const satisfies Record<OfferEvent, { from: TradeStatus; to: TradeStatus }>;

/**
 * The status an offer event leaves from and the one it moves to, for
 * guarded updates that check the status in SQL.
 */
export function offerTransition(event: OfferEvent) {
  return offerTransitions[event];
}

export type ListingEvent =
  // the pool ran short of a unit after one of its trades completed
  | "fill"
  | "withdraw"
  // the pool ran short of a unit with none of its trades completed
  | "break"
  // staff removed it, or its poster was banned
  | "remove";

/**
 * Which statuses each listing event leaves from, and where it goes. Only an
 * open listing moves: claims start trades beside it rather than moving it.
 */
const listingTransitions = {
  fill: { from: ["open"], to: "filled" },
  withdraw: { from: ["open"], to: "withdrawn" },
  break: { from: ["open"], to: "broken" },
  remove: { from: ["open"], to: "removed" },
} as const satisfies Record<ListingEvent, { from: readonly ListingStatus[]; to: ListingStatus }>;

/**
 * The statuses an event leaves from and the one it moves to, for guarded
 * updates that check the status in SQL.
 */
export function listingTransition(event: ListingEvent): {
  from: readonly ListingStatus[];
  to: ListingStatus;
} {
  return listingTransitions[event];
}

/**
 * How an open listing closes, or null while it stays open. Nothing closes
 * while one of its trades is live, since that trade's outcome decides how
 * it ends. A pool listing closes once its pool can't make a unit: filled
 * when any of its trades completed, else broken. A live trade's objekts
 * count toward the pool until it completes, and one that left the poster on
 * its way to the claimer has already been dropped. A buy listing has no
 * pool, so it never breaks, and fills once its completed trades' units
 * reach its most units. Applied after a trade ends and after the drain
 * drops departed objekts.
 */
export function listingClosing(listing: {
  units: ListingUnits;
  pool: number;
  live: boolean;
  completed: boolean;
  completedUnits: number;
}): Extract<ListingEvent, "fill" | "break"> | null {
  if (listing.live) return null;
  if (listing.units.kind === "buy") {
    return listing.completedUnits >= listing.units.maxUnits ? "fill" : null;
  }
  if (listing.pool >= listing.units.unitSize) return null;
  return listing.completed ? "fill" : "break";
}

/**
 * The listings that close (listingClosing()), by the event that closes them.
 */
export function closingListings<
  T extends Pick<TradeOffer, "id" | "unitSize" | "maxUnits"> &
    Omit<Parameters<typeof listingClosing>[0], "units">,
>(listings: readonly T[]) {
  const closing = new Map<Extract<ListingEvent, "fill" | "break">, T[]>();
  for (const listing of listings) {
    const event = listingClosing({ ...listing, units: listingUnits(listing) });
    if (event !== null) closing.set(event, [...(closing.get(event) ?? []), listing]);
  }
  return closing;
}

/**
 * How a listing takes claims and offers:
 * - `claim`: every claim starts a trade at once;
 * - `either`: a claim at the asking price starts a trade at once, and an
 *   offer on another amount waits for the poster;
 * - `offer`: every claim is an offer the poster accepts or declines. Any
 *   range row makes a listing one, since a range matches many serials and
 *   only the poster knows which they meant, and so does a payment with no
 *   asking price. Exact and "any of" rows name their collections.
 */
export type ListingAcceptance = "claim" | "either" | "offer";

export function listingAcceptance(
  wants: readonly { kind: TradeWantKind }[],
  mode: ListingOfferMode | null,
): ListingAcceptance {
  if (mode === "offer_only" || wants.some((want) => want.kind === "range")) {
    return "offer";
  }
  return mode === "price_or_offer" ? "either" : "claim";
}

/**
 * What a claim on a listing starts: a trade at once (`claim`) or an offer,
 * with the payment it records for each unit, sent by the listing's payment
 * side, or null when the listing has no payment.
 */
export type ClaimTerms = {
  kind: "claim" | "offer";
  payment: TradePayment | null;
};

/**
 * What a claim on a listing starts (ClaimTerms), from the amount per unit
 * the claimer proposed, if any. An amount equal to the asking price of a
 * listing open to offers accepts that price, so it claims at once like no
 * amount does. Null when the listing can't take what was sent: an amount
 * on a listing with no payment or a fixed price, or none on a listing
 * with no asking price.
 */
export function claimTerms(
  listing: {
    wants: readonly { kind: TradeWantKind }[];
    payment: ListingPayment | null;
  },
  proposed: number | undefined,
): ClaimTerms | null {
  const kind = listing.wants.some((want) => want.kind === "range") ? "offer" : "claim";
  const { payment } = listing;
  if (payment === null) {
    return proposed === undefined ? { kind, payment: null } : null;
  }
  const at = (amount: number): TradePayment => ({
    sender: payment.side,
    currency: payment.currency,
    amount,
  });
  switch (payment.mode) {
    case "price_only":
      return proposed === undefined ? { kind, payment: at(payment.amount) } : null;
    case "price_or_offer":
      return proposed === undefined || proposed === payment.amount
        ? { kind, payment: at(payment.amount) }
        : { kind: "offer", payment: at(proposed) };
    case "offer_only":
      return proposed === undefined ? null : { kind: "offer", payment: at(proposed) };
  }
}

/**
 * The columns a trade's row takes when it ends in this state.
 */
export function endedTradeColumns(trade: TradeState) {
  return {
    status: trade.status,
    cancelledBy: trade.status === "cancelled" ? trade.cancelledBy : null,
    cancelRequestedBy: null,
  };
}

/**
 * The listings a trade's items came from, each with the tokens it took from
 * that listing's pool, which a completion removes from the pool. A trade
 * from a buy listing finds it through the poster's payment item and takes
 * no tokens.
 */
export function tradeListings(
  items: readonly Pick<TradeOfferItem, "listingId" | "tokenId">[],
): Map<string, number[]> {
  const listings = new Map<string, number[]>();
  for (const { listingId, tokenId } of items) {
    if (listingId === null) continue;
    const tokens = listings.get(listingId) ?? [];
    if (tokenId !== null) tokens.push(tokenId);
    listings.set(listingId, tokens);
  }
  return listings;
}

/**
 * Where to look for the copies a trade's receivers accepted in place of a
 * pick: the listing each pick came from, with the accepted copy's token.
 */
export function substitutePools(
  items: readonly Pick<TradeOfferItem, "listingId" | "substituteTokenId">[],
): [string, number[]][] {
  return items.flatMap(({ listingId, substituteTokenId }): [string, number[]][] =>
    listingId !== null && substituteTokenId !== null ? [[listingId, [substituteTokenId]]] : [],
  );
}

/**
 * Each listing's picks a completed trade takes out of its pool, leaving out
 * listings it took none from. A pick whose receiver accepted another copy in
 * its place still leaves, unless that copy is one of the same listing's
 * pool rows (`pooled`): the drain took that copy out when it left the
 * poster, so either way the pool loses exactly the one copy given.
 */
export function leavingPicks(
  items: readonly Pick<TradeOfferItem, "listingId" | "tokenId" | "substituteTokenId">[],
  pooled: readonly Pick<TradeOfferItem, "offerId" | "tokenId">[],
): [string, number[]][] {
  return [
    ...tradeListings(
      items.filter(
        ({ listingId, substituteTokenId }) =>
          substituteTokenId === null ||
          !pooled.some((row) => row.offerId === listingId && row.tokenId === substituteTokenId),
      ),
    ),
  ].filter(([, tokenIds]) => tokenIds.length > 0);
}

/**
 * The listing a trade came from, a claim or an offer on it, which every
 * item from its pool names, or null for a direct offer.
 */
export function tradeListingId(items: readonly Pick<TradeOfferItem, "listingId">[]) {
  return items.find((item) => item.listingId !== null)?.listingId ?? null;
}

// a stored item as transitions take it (TradeItemState)
export function tradeItemState(
  item: Pick<TradeOfferItem, "kind" | "sender" | "transferredAt" | "markedPaidAt" | "confirmedAt">,
): TradeItemState {
  if (item.kind === "objekt") {
    return {
      kind: "objekt",
      sender: item.sender,
      transferred: item.transferredAt !== null,
    };
  }
  return {
    kind: "payment",
    sender: item.sender,
    stage:
      item.confirmedAt !== null ? "confirmed" : item.markedPaidAt === null ? "unpaid" : "marked",
  };
}

/**
 * Read a trade and its items, in id order, into the state transitions take.
 * A pending offer offers on a listing when any of its items came from one.
 * `from` may propose a direct offer, a counter to one, or the poster's counter on their listing,
 * while `to` proposes only on a listing, as its claimer, since a direct offer's recipient who
 * counters becomes the counter's `from`.
 * Throws on a listing, on a row the table's checks forbid, and on a pending offer `to` proposed off
 * a listing.
 */
export function tradeState(
  row: Pick<TradeOffer, "status" | "cancelledBy" | "proposedBy" | "cancelRequestedBy">,
  rows: readonly Pick<
    TradeOfferItem,
    "kind" | "sender" | "listingId" | "transferredAt" | "markedPaidAt" | "confirmedAt"
  >[],
): TradeState {
  const items = rows.map(tradeItemState);

  switch (row.status) {
    case "cancelled":
      if (row.cancelledBy === null) {
        throw new Error("cancelled trade without cancelled_by");
      }
      return { status: row.status, cancelledBy: row.cancelledBy, items };
    case "pending": {
      const fromListing = tradeListingId(rows) !== null;
      if (row.proposedBy === "from" || (row.proposedBy === "to" && fromListing)) {
        return { status: row.status, proposedBy: row.proposedBy, items };
      }
      throw new Error(
        `pending trade proposed by ${row.proposedBy ?? "nobody"} ${fromListing ? "on" : "off"} a listing`,
      );
    }
    case "accepted":
    case "disputed":
      return {
        status: row.status,
        cancelRequest: row.cancelRequestedBy,
        items,
      };
    case "completed":
    case "timed_out":
    case "declined":
    case "withdrawn":
    case "countered":
    case "expired":
    case "stale":
      return { status: row.status, items };
    case "open":
    case "claimed":
    case "filled":
    case "broken":
    case "removed":
      throw new Error(`${row.status} is a listing status`);
  }
}
