import { m } from "@/i18n/messages";
import { reportReasonLabel } from "@/lib/client/reports";
import {
  formatAmount,
  partyName,
  paymentMethodLabel,
} from "@/lib/client/trade-listings";
import {
  itemName,
  offerRoles,
  pinnedLabel,
  tradeTimeFormat,
  txUrl,
} from "@/lib/client/trades";
import { env } from "@/lib/env/client";
import { isOfferCloser, type TradeView } from "@/lib/universal/trades";
import type {
  OfferCloser,
  OfferEvent,
  TradeEvent,
  TradeSide,
} from "@apollo/database/web/types";
import { otherSide, owedAtDeadline } from "@apollo/trades/lifecycle";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { IconCheck, IconExternalLink } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { bold } from "../notifications/row-utils";
import { Timestamp } from "../ui/timestamp";

/**
 * The event's sentence as the viewer reads it, naming the other party in
 * bold, or both parties for staff. Staff members are never named. The
 * timeline and the chat's markers both word events with it.
 */
export function describeEvent(
  trade: TradeView,
  side: TradeSide | null,
  event: TradeEvent,
  /** when the event was recorded */
  at: Date,
): ReactNode {
  const appName = env.VITE_APP_NAME;
  const nameOf = (party: TradeSide) => partyName(trade.parties[party]);

  switch (event.type) {
    case "accepted":
      // an offer, one on a listing included, is accepted by the side that didn't propose it
      if (trade.proposedBy !== null) {
        return describeOfferEvent(trade, side, event);
      }
      // a claim, which its claimer accepted on the poster's terms
      return side === null ? (
        <ParaglideMessage
          message={m.trade_page_event_accepted_staff}
          inputs={{ claimer: nameOf("to"), poster: nameOf("from") }}
          markup={bold}
        />
      ) : (
        <ParaglideMessage
          message={
            side === "to"
              ? m.trade_page_event_accepted_you
              : m.trade_page_event_accepted_them
          }
          inputs={{ name: nameOf(otherSide(side)) }}
          markup={bold}
        />
      );
    case "item_transferred":
      return describeTransfer(trade, side, event, at);
    case "substitute_accepted":
      return describeSubstitute(trade, side, event, at);
    case "completed":
      return (
        <>
          <IconCheck
            aria-hidden
            className="inline size-3.5 align-[-0.125em] text-green-500"
          />{" "}
          {event.by === null
            ? m.trade_page_event_completed()
            : m.trade_page_event_completed_staff({ appName })}
        </>
      );
    case "cancelled":
      return event.by === "staff" ? (
        m.trade_page_event_cancelled_staff({ appName })
      ) : event.by === side ? (
        m.trade_page_event_cancelled_you()
      ) : (
        <ParaglideMessage
          message={m.trade_page_event_cancelled_them}
          inputs={{ name: nameOf(event.by) }}
          markup={bold}
        />
      );
    case "cancel_requested":
    case "cancel_request_withdrawn":
    case "cancel_request_declined":
    case "cancel_agreed":
    case "cancel_request_cleared":
      return describeCancelRequest(side, nameOf, event);
    case "disputed":
      return describeDispute(trade, side, event);
    case "deadline_extended":
      return (
        <ParaglideMessage
          message={
            side === null
              ? m.trade_page_event_extended_staff
              : m.trade_page_event_extended
          }
          inputs={{ appName, when: "" }}
          markup={{
            time: () => (
              <Timestamp
                date={new Date(event.deadlineAt)}
                format={tradeTimeFormat}
              />
            ),
          }}
        />
      );
    case "party_reminded":
      return describeReminder(trade, side, event);
    case "timed_out":
      return m.trade_page_event_timed_out();
    case "token_moved":
    case "token_untransferable": {
      const item = trade.items.find(({ tokenId }) => tokenId === event.tokenId);
      if (item === undefined) return null;
      const objekt = itemName(item);
      return event.type === "token_untransferable" ? (
        <ParaglideMessage
          message={m.trade_page_event_untransferable}
          inputs={{ objekt }}
          markup={bold}
        />
      ) : item.sender === side ? (
        <ParaglideMessage
          message={m.trade_page_event_moved_yours}
          inputs={{ objekt }}
          markup={bold}
        />
      ) : (
        <ParaglideMessage
          message={m.trade_page_event_moved_theirs}
          inputs={{ objekt, name: nameOf(item.sender) }}
          markup={bold}
        />
      );
    }
    case "message_removed":
      return m.trade_page_event_message_removed({ appName });
    case "feedback_removed":
      // a moderator removing a rating, naming whoever left it
      return event.side === side ? (
        m.trade_page_event_feedback_removed_rating_you({ appName })
      ) : (
        <ParaglideMessage
          message={m.trade_page_event_feedback_removed_rating_them}
          inputs={{ appName, name: nameOf(event.side) }}
          markup={bold}
        />
      );
    case "marked_paid": {
      const { payment } = trade;
      if (payment === null || payment.id !== event.itemId) return null;
      const amount = formatAmount(payment.amount, payment.currency);
      switch (viewer(side, payment.sender)) {
        case "you":
          return m.trade_page_event_marked_paid_you({ amount });
        case "them":
          return (
            <ParaglideMessage
              message={m.trade_page_event_marked_paid_them}
              inputs={{ amount, name: nameOf(payment.sender) }}
              markup={bold}
            />
          );
        case "staff":
          return (
            <ParaglideMessage
              message={m.trade_page_event_marked_paid_staff}
              inputs={{ amount, sender: nameOf(payment.sender) }}
              markup={bold}
            />
          );
      }
    }
    case "payment_confirmed": {
      const { payment } = trade;
      if (payment === null || payment.id !== event.itemId) return null;
      const recipient = otherSide(payment.sender);
      const inputs = {
        amount: formatAmount(payment.amount, payment.currency),
        method: paymentMethodLabel(event.method),
      };
      switch (viewer(side, recipient)) {
        case "you":
          return m.trade_page_event_payment_confirmed_you(inputs);
        case "them":
          return (
            <ParaglideMessage
              message={m.trade_page_event_payment_confirmed_them}
              inputs={{ ...inputs, name: nameOf(recipient) }}
              markup={bold}
            />
          );
        case "staff":
          return (
            <ParaglideMessage
              message={m.trade_page_event_payment_confirmed_staff}
              inputs={{
                ...inputs,
                recipient: nameOf(recipient),
                sender: nameOf(payment.sender),
              }}
              markup={bold}
            />
          );
      }
    }
    default:
      // only a trade that started as an offer writes these
      return trade.proposedBy === null
        ? null
        : describeOfferEvent(trade, side, event);
  }
}

/**
 * A step of a request to cancel, as the party who took it reads it and as
 * anyone else does. Clearing it is nobody's step.
 */
function describeCancelRequest(
  side: TradeSide | null,
  nameOf: (side: TradeSide) => string,
  event: Extract<
    TradeEvent,
    {
      type:
        | "cancel_requested"
        | "cancel_request_withdrawn"
        | "cancel_request_declined"
        | "cancel_agreed"
        | "cancel_request_cleared";
    }
  >,
) {
  if (event.type === "cancel_request_cleared") {
    return m.trade_page_event_cancel_request_cleared();
  }
  const copy = cancelRequestCopy[event.type];
  return event.by === side ? (
    copy.you()
  ) : (
    <ParaglideMessage
      message={copy.them}
      inputs={{ name: nameOf(event.by) }}
      markup={bold}
    />
  );
}

const cancelRequestCopy = {
  cancel_requested: {
    you: m.trade_page_event_cancel_requested_you,
    them: m.trade_page_event_cancel_requested_them,
  },
  cancel_request_withdrawn: {
    you: m.trade_page_event_cancel_request_withdrawn_you,
    them: m.trade_page_event_cancel_request_withdrawn_them,
  },
  cancel_request_declined: {
    you: m.trade_page_event_cancel_request_declined_you,
    them: m.trade_page_event_cancel_request_declined_them,
  },
  cancel_agreed: {
    you: m.trade_page_event_cancel_agreed_you,
    them: m.trade_page_event_cancel_agreed_them,
  },
};

/**
 * Which wording the viewer reads: `you` on `actor`'s side, `them` on its
 * other party's, and `staff`, which names both parties, for staff.
 */
function viewer(side: TradeSide | null, actor: TradeSide) {
  if (side === null) return "staff";
  return side === actor ? "you" : "them";
}

/**
 * An ending a ban, an account deletion or the listing closing caused, which names neither party,
 * worded for a counter when the trade is one.
 */
function closedEvent(by: OfferCloser, counter: boolean) {
  switch (by) {
    case "staff":
      return (
        counter
          ? m.trade_page_event_closed_staff_counter
          : m.trade_page_event_closed_staff
      )({ appName: env.VITE_APP_NAME });
    case "deletion":
      return (
        counter
          ? m.trade_page_event_closed_deletion_counter
          : m.trade_page_event_closed_deletion
      )();
    case "listing":
      return (
        counter
          ? m.trade_page_event_closed_listing_counter
          : m.trade_page_event_closed_listing
      )();
  }
}

/**
 * An offer's step 0, which one side proposes and the other answers, and
 * how it ended unaccepted, which a ban's closing puts down to staff without
 * naming who was banned, an account deletion's to the deletion, and a
 * listing's closing to the listing. An offer on a listing says so where
 * that reads differently, and a counter is named a counter throughout, a
 * counter to a counter, or a counter countered, a new counter.
 */
function describeOfferEvent(
  trade: TradeView,
  side: TradeSide | null,
  event: OfferEvent | { type: "accepted" },
): ReactNode {
  const { proposedBy, answeredBy, sender, recipient } = offerRoles(trade);
  const onListing = trade.listingId !== null;
  const { parent } = trade;
  const counter = parent !== null;
  const linkTo =
    (id: string) =>
    ({ children }: { children?: ReactNode }) => (
      <Link
        to="/trade/$id"
        params={{ id }}
        className="text-cosmo hover:underline dark:text-cosmo-text"
      >
        {children}
      </Link>
    );

  switch (event.type) {
    case "offered":
      // a counter links back to the offer or counter it answers
      return parent === null ? (
        <ParaglideMessage
          message={
            (onListing
              ? {
                  you: m.trade_page_event_offered_listing_you,
                  them: m.trade_page_event_offered_listing_them,
                  staff: m.trade_page_event_offered_listing_staff,
                }
              : {
                  you: m.trade_page_event_offered_you,
                  them: m.trade_page_event_offered_them,
                  staff: m.trade_page_event_offered_staff,
                })[viewer(side, proposedBy)]
          }
          inputs={{ sender, recipient }}
          markup={bold}
        />
      ) : (
        <ParaglideMessage
          message={
            (parent.kind === "counter"
              ? {
                  you: m.trade_page_event_counter_offered_again_you,
                  them: m.trade_page_event_counter_offered_again_them,
                  staff: m.trade_page_event_counter_offered_again_staff,
                }
              : {
                  you: m.trade_page_event_counter_offered_you,
                  them: m.trade_page_event_counter_offered_them,
                  staff: m.trade_page_event_counter_offered_staff,
                })[viewer(side, proposedBy)]
          }
          inputs={{ sender, recipient }}
          markup={{ ...bold, link: linkTo(parent.id) }}
        />
      );
    // a counter, on a listing or not, reads as accepting the counter
    case "accepted":
      return (
        <ParaglideMessage
          message={
            (counter
              ? {
                  you: m.trade_page_event_accepted_counter_you,
                  them: m.trade_page_event_accepted_counter_them,
                  staff: m.trade_page_event_accepted_counter_staff,
                }
              : onListing
                ? {
                    you: m.trade_page_event_accepted_listing_offer_you,
                    them: m.trade_page_event_accepted_listing_offer_them,
                    staff: m.trade_page_event_accepted_listing_offer_staff,
                  }
                : {
                    you: m.trade_page_event_accepted_offer_you,
                    them: m.trade_page_event_accepted_offer_them,
                    staff: m.trade_page_event_accepted_offer_staff,
                  })[viewer(side, answeredBy)]
          }
          inputs={{ sender, recipient }}
          markup={bold}
        />
      );
    case "declined":
      if (isOfferCloser(event.by)) return closedEvent(event.by, counter);
      return (
        <ParaglideMessage
          message={
            (counter
              ? {
                  you: m.trade_page_event_declined_counter_you,
                  them: m.trade_page_event_declined_counter_them,
                  staff: m.trade_page_event_declined_counter_staff,
                }
              : {
                  you: m.trade_page_event_declined_you,
                  them: m.trade_page_event_declined_them,
                  staff: m.trade_page_event_declined_staff,
                })[viewer(side, event.by)]
          }
          inputs={{ sender, recipient }}
          markup={bold}
        />
      );
    case "withdrawn":
      if (isOfferCloser(event.by)) return closedEvent(event.by, counter);
      return side === event.by ? (
        (counter
          ? m.trade_page_event_withdrawn_counter_you
          : m.trade_page_event_withdrawn_you)()
      ) : (
        <ParaglideMessage
          message={
            counter
              ? m.trade_page_event_withdrawn_counter_them
              : m.trade_page_event_withdrawn_them
          }
          inputs={{ sender }}
          markup={bold}
        />
      );
    case "countered":
      return (
        <ParaglideMessage
          message={
            (counter
              ? {
                  you: m.trade_page_event_countered_again_you,
                  them: m.trade_page_event_countered_again_them,
                  staff: m.trade_page_event_countered_again_staff,
                }
              : {
                  you: m.trade_page_event_countered_you,
                  them: m.trade_page_event_countered_them,
                  staff: m.trade_page_event_countered_staff,
                })[viewer(side, answeredBy)]
          }
          inputs={{ sender, recipient }}
          markup={{ ...bold, link: linkTo(event.counterId) }}
        />
      );
    case "expired":
      return side === answeredBy ? (
        (counter
          ? m.trade_page_event_expired_counter_you
          : m.trade_page_event_expired_you)()
      ) : (
        <ParaglideMessage
          message={
            counter
              ? m.trade_page_event_expired_counter_them
              : m.trade_page_event_expired_them
          }
          inputs={{ recipient }}
          markup={bold}
        />
      );
    case "stale":
      return describeStale(trade, side, event);
    default:
      return event satisfies never;
  }
}

/**
 * Why an offer went stale: the poster edited the listing it was on, which
 * is always their (`from`) side, or an offered objekt left its holder or
 * turned untransferable. A counter says the counter can't go ahead.
 */
function describeStale(
  trade: TradeView,
  side: TradeSide | null,
  event: Extract<OfferEvent, { type: "stale" }>,
): ReactNode {
  const counter = trade.parent !== null;
  if (event.reason === "edited") {
    return side === "from" ? (
      (counter
        ? m.trade_page_event_stale_edited_you_counter
        : m.trade_page_event_stale_edited_you)()
    ) : (
      <ParaglideMessage
        message={
          counter
            ? m.trade_page_event_stale_edited_them_counter
            : m.trade_page_event_stale_edited_them
        }
        inputs={{ name: partyName(trade.parties.from) }}
        markup={bold}
      />
    );
  }
  const item = trade.items.find(({ tokenId }) => tokenId === event.tokenId);
  if (item === undefined) return null;
  return event.reason === "untransferable" ? (
    <ParaglideMessage
      message={
        counter
          ? m.trade_page_event_stale_untransferable_counter
          : m.trade_page_event_stale_untransferable
      }
      inputs={{ objekt: itemName(item) }}
      markup={bold}
    />
  ) : item.sender === side ? (
    <ParaglideMessage
      message={
        counter
          ? m.trade_page_event_stale_yours_counter
          : m.trade_page_event_stale_yours
      }
      inputs={{ objekt: itemName(item) }}
      markup={bold}
    />
  ) : (
    <ParaglideMessage
      message={
        counter
          ? m.trade_page_event_stale_theirs_counter
          : m.trade_page_event_stale_theirs
      }
      inputs={{
        objekt: itemName(item),
        name: partyName(trade.parties[item.sender]),
      }}
      markup={bold}
    />
  );
}

/**
 * A dispute: a party's names its reason, while a ban's or a passed
 * deadline's reads as staff pausing the trade, never naming who was banned.
 */
function describeDispute(
  trade: TradeView,
  side: TradeSide | null,
  event: Extract<TradeEvent, { type: "disputed" }>,
) {
  const appName = env.VITE_APP_NAME;
  switch (event.by) {
    case "staff":
      return m.trade_page_event_disputed_staff({ appName });
    case "deadline":
      return {
        objekts: m.trade_page_event_disputed_deadline,
        payment: m.trade_page_event_disputed_deadline_payment,
        both: m.trade_page_event_disputed_deadline_both,
      }[owedAtDeadline(trade.state.items)]({ appName });
    default:
      return event.by === side ? (
        m.trade_page_event_disputed_you({
          reason: reportReasonLabel(event.reason),
        })
      ) : (
        <ParaglideMessage
          message={m.trade_page_event_disputed_them}
          inputs={{
            name: partyName(trade.parties[event.by]),
            reason: reportReasonLabel(event.reason),
          }}
          markup={bold}
        />
      );
  }
}

/**
 * An objekt the drain saw reach its receiver, with a link to the transfer.
 */
function describeTransfer(
  trade: TradeView,
  side: TradeSide | null,
  event: Extract<TradeEvent, { type: "item_transferred" }>,
  at: Date,
) {
  const item = trade.items.find(({ id }) => id === event.itemId);
  if (item === undefined) return null;

  return (
    <>
      {/* "@y received X" names the receiver, which also reads for staff */}
      {item.sender === side || side === null ? (
        <ParaglideMessage
          message={m.trade_page_event_sent_by_you}
          inputs={{
            objekt: itemName(item),
            name: partyName(trade.parties[otherSide(item.sender)]),
          }}
          markup={bold}
        />
      ) : (
        <ParaglideMessage
          message={m.trade_page_event_sent_to_you}
          inputs={{ objekt: itemName(item) }}
          markup={bold}
        />
      )}{" "}
      {transferLink(event.hash, at)}
    </>
  );
}

// a transfer's link to the block explorer, inline after an event's text
function transferLink(hash: string, at: Date) {
  return (
    <a
      href={txUrl(hash, at)}
      target="_blank"
      rel="noopener"
      aria-label={m.trade_page_view_transfer()}
      title={m.trade_page_view_transfer()}
      className="inline-flex align-middle text-muted-foreground hover:text-foreground"
    >
      <IconExternalLink className="size-3.5" />
    </a>
  );
}

// a moderator's reminder that the trade is waiting on a party, naming whoever it went to
function describeReminder(
  trade: TradeView,
  side: TradeSide | null,
  event: Extract<TradeEvent, { type: "party_reminded" }>,
) {
  const appName = env.VITE_APP_NAME;
  return event.side === side ? (
    m.trade_page_event_reminded_you({ appName })
  ) : (
    <ParaglideMessage
      message={m.trade_page_event_reminded_them}
      inputs={{ appName, name: partyName(trade.parties[event.side]) }}
      markup={bold}
    />
  );
}

// the reason staff gave for an action they took on the trade
export function eventNote(event: TradeEvent) {
  return "note" in event ? event.note : null;
}

/**
 * The receiver accepting another copy in place of a pinned objekt: "You
 * accepted X #00002 in place of #00001", or "@y accepted …" for the sender
 * and staff.
 */
function describeSubstitute(
  trade: TradeView,
  side: TradeSide | null,
  event: Extract<TradeEvent, { type: "substitute_accepted" }>,
  at: Date,
) {
  const item = trade.items.find(({ id }) => id === event.itemId);
  if (item === undefined) return null;
  const receiver = otherSide(item.sender);
  const inputs = {
    objekt: itemName({ ...item, serial: item.substitute?.serial ?? null }),
    pinned: pinnedLabel(item),
  };

  return (
    <>
      {receiver === side ? (
        <ParaglideMessage
          message={m.trade_page_event_substitute_you}
          inputs={inputs}
          markup={bold}
        />
      ) : (
        <ParaglideMessage
          message={m.trade_page_event_substitute_them}
          inputs={{ ...inputs, name: partyName(trade.parties[receiver]) }}
          markup={bold}
        />
      )}{" "}
      {transferLink(event.hash, at)}
    </>
  );
}
