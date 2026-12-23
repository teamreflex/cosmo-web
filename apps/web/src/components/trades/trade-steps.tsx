import { m } from "@/i18n/messages";
import { offerRoles } from "@/lib/client/trades";
import type { TradeView as Trade } from "@/lib/universal/trades";
import { cn } from "@/lib/utils";
import type { TradeSide, TradeStatus } from "@apollo/database/web/types";
import { CLAIM_WINDOW } from "@apollo/trades/timers";

const stepTones = {
  done: {
    box: "border-teal-500/30 bg-teal-500/8",
    eyebrow: "text-teal-700 dark:text-teal-500",
  },
  current: {
    box: "border-amber-500/45 bg-amber-500/10",
    eyebrow: "text-amber-700 dark:text-amber-400",
  },
  dispute: {
    box: "border-destructive/45 bg-destructive/10",
    eyebrow: "text-destructive",
  },
  paused: {
    box: "border-border bg-muted/50",
    eyebrow: "text-muted-foreground",
  },
  todo: {
    box: "border-border bg-card text-muted-foreground",
    eyebrow: "text-muted-foreground",
  },
};

// the statuses a trade shows its steps in; the rest ended without completing
const steppedStatuses: TradeStatus[] = ["pending", "accepted", "disputed", "completed"];

/**
 * The first step's title for the viewer. The side that didn't set the
 * terms accepts them: an offer's other side, or a listing's claimer, since
 * its poster (`from`) set a claim's terms. A pending offer waits on them,
 * and an accepted trade says who accepted whose offer, counter or listing.
 */
function acceptStepTitle(trade: Trade, side: TradeSide | null) {
  const { answeredBy, sender, recipient } = offerRoles(trade);
  const listing = trade.proposedBy === null;
  const counter = trade.parent !== null;

  if (trade.state.status === "pending") {
    return side === answeredBy
      ? (counter ? m.trade_page_step_counter_you : m.trade_page_step_offer_you)()
      : m.trade_page_step_offer_them({ name: recipient });
  }
  if (side === null) {
    return listing
      ? m.trade_page_step_accepted_staff({ claimer: recipient, poster: sender })
      : (counter
          ? m.trade_page_step_accepted_counter_staff
          : m.trade_page_step_accepted_offer_staff)({ sender, recipient });
  }
  if (side === answeredBy) {
    return (
      listing
        ? m.trade_page_step_accepted_you
        : counter
          ? m.trade_page_step_accepted_counter_you
          : m.trade_page_step_accepted_offer_you
    )({ name: sender });
  }
  return (
    listing
      ? m.trade_page_step_accepted_them
      : counter
        ? m.trade_page_step_accepted_counter_them
        : m.trade_page_step_accepted_offer_them
  )({ name: recipient });
}

/**
 * Accept, both send, complete, with a segment per transfer in the middle
 * step, or one bar once segments would be too thin to read. A pending offer
 * is on the first step, which the side that didn't propose it takes by
 * accepting it. Phones show only the step the trade is on, with how long a
 * pending offer's second step will take. A trade or offer that ended
 * without completing has no steps left to show. A dispute staff opened by
 * banning a party reads as a neutral pause, as its alert does.
 */
export default function TradeSteps({ trade, side }: { trade: Trade; side: TradeSide | null }) {
  const { status } = trade.state;
  if (!steppedStatuses.includes(status)) return null;

  const offer = status === "pending";
  const completed = status === "completed";
  const paused = trade.dispute?.event.by === "staff" || trade.dispute?.event.by === "deadline";
  // the payment counts as a transfer, seen once its recipient confirms it
  const transfers = [
    ...trade.items.map((item) => item.status === "sent"),
    ...(trade.payment === null ? [] : [trade.payment.status === "confirmed"]),
  ];
  const count = transfers.length;
  const seen = transfers.filter(Boolean).length;
  const steps: {
    tone: keyof typeof stepTones;
    eyebrow: string;
    title: string;
  }[] = [
    offer
      ? {
          tone: "current",
          eyebrow: m.trade_page_step({ step: 1 }),
          title: acceptStepTitle(trade, side),
        }
      : {
          tone: "done",
          eyebrow: m.trade_page_step_done({ step: 1 }),
          title: acceptStepTitle(trade, side),
        },
    {
      tone: completed
        ? "done"
        : offer
          ? "todo"
          : paused
            ? "paused"
            : status === "disputed"
              ? "dispute"
              : "current",
      eyebrow: completed
        ? m.trade_page_step_done({ step: 2 })
        : paused
          ? m.trade_page_step_paused({ step: 2 })
          : status === "disputed"
            ? m.trade_page_step_dispute({ step: 2 })
            : m.trade_page_step({ step: 2 }),
      title: (trade.payment === null ? m.trade_page_step_send : m.trade_page_step_send_payment)({
        seen,
        count,
      }),
    },
    {
      tone: completed ? "done" : "todo",
      eyebrow: completed ? m.trade_page_step_done({ step: 3 }) : m.trade_page_step({ step: 3 }),
      title: m.trade_page_step_complete(),
    },
  ];
  const current = offer ? 0 : completed ? 2 : 1;

  return (
    <ol
      aria-label={m.trade_page_steps()}
      className="grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-3"
    >
      {steps.map((step, index) => (
        <li
          key={step.eyebrow}
          aria-current={index === current ? "step" : undefined}
          className={cn(
            "flex min-w-0 flex-col gap-1 rounded-md border px-3 py-2.5",
            stepTones[step.tone].box,
            index !== current && "max-sm:hidden",
          )}
        >
          <span
            className={cn(
              "text-xxs font-medium tracking-widest uppercase",
              stepTones[step.tone].eyebrow,
            )}
          >
            {step.eyebrow}
          </span>
          {/* a COSMO username can be a 42-character address */}
          <span className="text-sm font-semibold wrap-anywhere tabular-nums">{step.title}</span>
          {offer && index === 0 && (
            <span className="text-xs text-muted-foreground sm:hidden">
              {(trade.payment === null
                ? m.trade_page_step_offer_then
                : m.trade_page_step_offer_then_pay)({
                hours: CLAIM_WINDOW / 3_600_000,
              })}
            </span>
          )}
          {index === 1 &&
            (count > 12 ? (
              <span aria-hidden className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-muted">
                <span
                  className="block h-full rounded-full bg-teal-500"
                  style={{ width: `${(seen / count) * 100}%` }}
                />
              </span>
            ) : (
              // seen transfers fill from the left, whichever arrived first
              <span aria-hidden className="flex gap-0.75 pt-0.5">
                {Array.from({ length: count }, (_, position) => (
                  <span
                    key={position}
                    className={cn(
                      "h-1.5 min-w-0 flex-1 rounded-full",
                      position < seen ? "bg-teal-500" : "bg-muted",
                    )}
                  />
                ))}
              </span>
            ))}
        </li>
      ))}
    </ol>
  );
}
