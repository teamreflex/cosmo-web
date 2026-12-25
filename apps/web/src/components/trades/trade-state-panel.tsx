import { m } from "@/i18n/messages";
import { reportReasonLabel } from "@/lib/client/reports";
import { partyName } from "@/lib/client/trade-listings";
import { itemName, tradeTimeFormat } from "@/lib/client/trades";
import { env } from "@/lib/env/client";
import { tradeOwedAtDeadline, type TradeView as Trade } from "@/lib/universal/trades";
import { cn } from "@/lib/utils";
import type { TradeCanceller, TradeSide } from "@apollo/database/web/types";
import { otherSide } from "@apollo/trades/lifecycle";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconFlag,
  IconHourglassEmpty,
  IconPlayerPause,
  IconX,
} from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import type { FeedbackWindow } from "../feedback/feedback-leave-dialog";
import FeedbackPrompt from "../feedback/feedback-prompt";
import { bold } from "../notifications/row-utils";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "../ui/alert";
import { buttonVariants } from "../ui/button";
import { Timestamp } from "../ui/timestamp";
import { OfferEndedAlert } from "./offer-view";

/**
 * Where the trade stands when it isn't simply running: how it ended, the
 * dispute that froze it, an objekt that can no longer reach its receiver,
 * or how an offer ended before it was accepted. Staff read it in the third
 * person.
 */
export default function TradeStatePanel({
  trade,
  side,
  onLeave,
}: {
  trade: Trade;
  side: TradeSide | null;
  onLeave?: (feedbackWindow: FeedbackWindow) => void;
}) {
  if (trade.stage === "offer") {
    return <OfferEndedAlert trade={trade} side={side} />;
  }
  const appName = env.VITE_APP_NAME;
  const { state } = trade;

  switch (state.status) {
    case "accepted":
      return trade.items.map((item) => {
        if (item.status !== "moved" && item.status !== "untransferable") {
          return null;
        }
        const objekt = itemName(item);
        const yours = item.sender === side;
        const receiver = otherSide(item.sender);
        return (
          <Alert key={item.id} variant="warning">
            <IconAlertTriangle />
            <AlertTitle>
              <ParaglideMessage
                message={
                  item.status === "moved"
                    ? yours
                      ? m.trade_page_moved_yours_title
                      : m.trade_page_moved_theirs_title
                    : yours
                      ? m.trade_page_untransferable_yours_title
                      : m.trade_page_untransferable_theirs_title
                }
                inputs={{ objekt }}
                markup={bold}
              />
            </AlertTitle>
            <AlertDescription>
              {yours
                ? item.status === "moved"
                  ? m.trade_page_moved_yours_body({
                      name: partyName(trade.parties[receiver]),
                    })
                  : m.trade_page_untransferable_yours_body({
                      name: partyName(trade.parties[receiver]),
                    })
                : side === null
                  ? m.trade_page_problem_staff_body({
                      sender: partyName(trade.parties[item.sender]),
                      receiver: partyName(trade.parties[receiver]),
                    })
                  : m.trade_page_problem_theirs_body()}
            </AlertDescription>
          </Alert>
        );
      });
    case "disputed":
      return <DisputedAlert trade={trade} side={side} />;
    case "completed": {
      const staff = trade.events.findLast(
        ({ event }) => event.type === "completed" && event.by === "staff",
      )?.event;
      const last = trade.items.reduce<Date | null>(
        (latest, { transferredAt }) =>
          transferredAt !== null && (latest === null || transferredAt > latest)
            ? transferredAt
            : latest,
        null,
      );
      return (
        <Alert className="*:[svg]:text-emerald-700 dark:*:[svg]:text-emerald-400">
          <IconCircleCheck />
          <AlertTitle>
            {staff === undefined
              ? trade.payment === null
                ? m.trade_page_completed_title({ count: trade.items.length })
                : m.trade_page_completed_title_payment({
                    count: trade.items.length,
                  })
              : m.trade_page_completed_staff({ appName })}
          </AlertTitle>
          {staff === undefined && last !== null && (
            <AlertDescription>
              <ParaglideMessage
                message={m.trade_page_completed_last}
                inputs={{ when: "" }}
                markup={{
                  time: () => <Timestamp date={last} format={tradeTimeFormat} />,
                }}
              />
            </AlertDescription>
          )}
          {staff !== undefined && "note" in staff && staff.note !== null && (
            <AlertDescription>
              <StaffNote note={staff.note} />
            </AlertDescription>
          )}
          {onLeave !== undefined && <FeedbackPrompt trade={trade} onLeave={onLeave} />}
        </Alert>
      );
    }
    case "cancelled":
      return (
        <CancelledAlert
          trade={trade}
          side={side}
          onLeave={onLeave}
          cancelledBy={state.cancelledBy}
        />
      );
    case "timed_out":
      return <TimedOutAlert trade={trade} />;
    default:
      return null;
  }
}

/**
 * Who cancelled the trade, both parties when one agreed to the other's
 * request, the reason staff gave, that sent objekts aren't
 * moved back, and whether its parties can rate each other.
 */
function CancelledAlert({
  trade,
  side,
  onLeave,
  cancelledBy,
}: {
  trade: Trade;
  side: TradeSide | null;
  onLeave?: (feedbackWindow: FeedbackWindow) => void;
  cancelledBy: TradeCanceller;
}) {
  const appName = env.VITE_APP_NAME;
  const cancel = trade.events.findLast(({ event }) => event.type === "cancelled")?.event;
  const note = cancel !== undefined && "note" in cancel ? cancel.note : null;
  const sent = trade.items.some((item) => item.status === "sent");
  const unrated = trade.feedback.state === "ineligible";
  return (
    <Alert variant={cancelledBy === "staff" ? "destructive" : "default"}>
      <IconX />
      <AlertTitle>
        {cancelledBy === "staff"
          ? m.trade_page_cancelled_staff({ appName })
          : cancelledBy === "both"
            ? side === null
              ? m.trade_page_cancelled_both_staff({
                  from: partyName(trade.parties.from),
                  to: partyName(trade.parties.to),
                })
              : m.trade_page_cancelled_both({
                  name: partyName(trade.parties[otherSide(side)]),
                })
            : cancelledBy === side
              ? m.trade_page_cancelled_you()
              : m.trade_page_cancelled_them({
                  name: partyName(trade.parties[cancelledBy]),
                })}
      </AlertTitle>
      {(note !== null || sent || unrated) && (
        <AlertDescription className="flex flex-col gap-1 text-pretty [&_p:not(:last-child)]:mb-0">
          {note !== null && <StaffNote note={note} />}
          {sent && <p>{m.trade_page_not_reversed({ appName })}</p>}
          {unrated && (
            <p>
              {cancelledBy === "both"
                ? m.trade_page_cancel_agree_no_feedback()
                : m.feedback_no_transfer()}
            </p>
          )}
        </AlertDescription>
      )}
      {onLeave !== undefined && <FeedbackPrompt trade={trade} onLeave={onLeave} />}
    </Alert>
  );
}

/**
 * The dispute that froze the trade: who opened it and why, what happens
 * next, and when. Its note is only for moderators. A dispute staff opened
 * when a party was banned reads as a neutral pause.
 */
function DisputedAlert({ trade, side }: { trade: Trade; side: TradeSide | null }) {
  const appName = env.VITE_APP_NAME;
  const { dispute } = trade;
  if (dispute === null) return null;
  const { event } = dispute;
  const paused = event.by === "staff" || event.by === "deadline";
  const time = () => <Timestamp date={dispute.at} format={tradeTimeFormat} />;
  return (
    <Alert variant={paused ? "default" : "destructive"}>
      {paused ? <IconPlayerPause /> : <IconFlag />}
      <AlertTitle>
        {event.by === "staff"
          ? m.trade_page_disputed_staff({ appName })
          : event.by === "deadline"
            ? {
                objekts: m.trade_page_disputed_deadline,
                payment: m.trade_page_disputed_deadline_payment,
                both: m.trade_page_disputed_deadline_both,
              }[tradeOwedAtDeadline(trade, dispute.at)]({ appName })
            : event.by === side
              ? m.trade_page_disputed_you({
                  reason: reportReasonLabel(event.reason),
                })
              : m.trade_page_disputed_them({
                  name: partyName(trade.parties[event.by]),
                  reason: reportReasonLabel(event.reason),
                })}
      </AlertTitle>
      <AlertDescription className="flex flex-col gap-1 text-pretty [&_p:not(:last-child)]:mb-0">
        <p>
          {side === null
            ? paused
              ? m.trade_page_disputed_body_staff_paused()
              : m.trade_page_disputed_body_staff()
            : paused
              ? m.trade_page_disputed_body_paused()
              : m.trade_page_disputed_body()}
        </p>
        <p className="text-xs">
          {paused ? (
            <ParaglideMessage
              message={m.trade_page_disputed_meta_paused}
              inputs={{ when: "" }}
              markup={{ time }}
            />
          ) : (
            <ParaglideMessage
              message={m.trade_page_disputed_meta}
              inputs={{ when: "", report: event.reportId.slice(0, 8) }}
              markup={{ time }}
            />
          )}
        </p>
      </AlertDescription>
    </Alert>
  );
}

// that time ran out with nothing sent, and the way back to the listing
function TimedOutAlert({ trade }: { trade: Trade }) {
  return (
    <Alert variant="warning">
      <IconHourglassEmpty />
      <AlertTitle>{m.trade_page_timed_out()}</AlertTitle>
      {trade.listingId !== null && (
        <AlertAction>
          <ViewListingLink listingId={trade.listingId} />
        </AlertAction>
      )}
    </Alert>
  );
}

// the way back to the listing a timed-out trade came from
function ViewListingLink({ listingId }: { listingId: string }) {
  return (
    <Link
      to="/market/listing/$id"
      params={{ id: listingId }}
      className={cn(buttonVariants({ variant: "outline", size: "sm" }), "w-fit no-underline!")}
    >
      {m.trade_page_view_listing()}
    </Link>
  );
}

/**
 * The reason staff gave when they ended the trade, which may be one long
 * unbroken string such as a link.
 */
function StaffNote({ note }: { note: string }) {
  return (
    <p dir="auto" className="wrap-anywhere">
      {m.trade_page_reason_given({ note })}
    </p>
  );
}
