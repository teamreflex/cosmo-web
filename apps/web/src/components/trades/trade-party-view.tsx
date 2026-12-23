import { m } from "@/i18n/messages";
import { formatAmount, partyName } from "@/lib/client/trade-listings";
import { env } from "@/lib/env/client";
import type { TradeParty, TradeView as Trade } from "@/lib/universal/trades";
import { cn } from "@/lib/utils";
import type { TradeSide } from "@apollo/database/web/types";
import {
  cancelMode,
  cancelRequestOf,
  isDelivered,
  nextStep,
  otherSide,
  partyAction,
  type PartyEvent,
  type PartyFacts,
  type TradeState,
} from "@apollo/trades/lifecycle";
import { IconCopy, IconFlag, IconX } from "@tabler/icons-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { useCopyToClipboard } from "usehooks-ts";
import { FeedbackBar } from "../feedback/feedback-prompt";
import { useFeedbackLeave } from "../feedback/use-feedback-leave";
import { Button } from "../ui/button";
import CancelRequestCard from "./cancel-request-card";
import {
  AgreeCancelDialog,
  type CancelAskReason,
  RequestCancelDialog,
} from "./cancel-request-dialogs";
import CancelTradeDialog from "./cancel-trade-dialog";
import OpenDisputeDialog from "./open-dispute-dialog";
import TradeLayout from "./trade-layout";

/**
 * The page as one of its parties sees it. While they still owe objekts
 * before the deadline it says what to send to whom, with their partner's
 * COSMO ID to copy, and it offers cancel and dispute wherever the server
 * would allow them, in the phone bar below tablet width. Once the trade
 * ended, the phone bar holds Leave feedback while the viewer may rate.
 */
export default function TradePartyView({
  trade,
  side,
}: {
  trade: Extract<Trade, { stage: "trade" }>;
  side: TradeSide;
}) {
  const [dialog, setDialog] = useState<"cancel" | "request" | "agree" | "dispute" | null>(null);
  const feedbackLeave = useFeedbackLeave(trade, side);
  const { feedback } = trade;
  const counterparty = trade.parties[otherSide(side)];
  /**
   * The same judgement the server makes, so a refused action refetches
   * into a page that no longer offers it.
   */
  const facts = {
    deadlinePassed: trade.deadlinePassed,
    arrived: trade.items.some((item) => item.status === "arrived"),
  };
  const owing = nextStep(trade.state, side, facts) !== null;
  /**
   * Only waiting objekts are left to send: an arrived one waits for the
   * drain, and one that moved or can't move can't be sent. Copy only helps
   * while one is.
   */
  const waiting = trade.items.filter(
    (item) => item.sender === side && item.status === "waiting",
  ).length;
  const copyName = owing && waiting > 0 ? counterparty.cosmoUsername : null;
  const cancelling = cancelOptions(trade.state, side, facts);
  const { request, cancel } = cancelling;
  const offered = {
    cancel: cancel === "now",
    request: cancel === "ask",
    agree: cancelling.agree,
    dispute: partyAction(trade.state, { type: "dispute", by: side }, facts).ok,
  };
  // an action the trade no longer offers closes its dialog for good
  if (dialog !== null && !offered[dialog]) setDialog(null);
  const sent = trade.state.items.some(isDelivered);
  const bar = copyName !== null || cancel !== null || offered.dispute;
  // Copy takes its own row in the phone bar when Cancel and Dispute join it
  const barRows = copyName !== null && cancel !== null ? 2 : 1;

  return (
    <>
      <TradeLayout
        trade={trade}
        side={side}
        onLeave={feedbackLeave.leave}
        notice={
          request !== null && (
            <CancelRequestCard
              tradeId={trade.id}
              listingId={trade.listingId}
              name={partyName(counterparty)}
              request={
                request === side
                  ? { mine: true, withdraw: cancelling.withdraw }
                  : {
                      mine: false,
                      decline: cancelling.decline,
                      agree: cancelling.agree,
                      recording: cancelling.agreeLater,
                    }
              }
              onAgree={() => setDialog("agree")}
            />
          )
        }
        strip={
          <ActionStrip
            trade={trade}
            side={side}
            counterparty={counterparty}
            owing={owing}
            waiting={waiting}
          >
            {bar && (
              <div className="flex flex-wrap gap-2 max-md:hidden">
                {copyName !== null && <CopyCosmoId username={copyName} />}
                <PartyActions cancel={cancel} dispute={offered.dispute} onOpen={setDialog} />
              </div>
            )}
          </ActionStrip>
        }
        bar={
          bar
            ? {
                rows: barRows,
                children: (
                  <div className="flex flex-1 flex-wrap gap-2">
                    {copyName !== null && (
                      <CopyCosmoId
                        username={copyName}
                        className={cn("h-11 flex-1", barRows === 2 && "basis-full")}
                      />
                    )}
                    <PartyActions
                      cancel={cancel}
                      dispute={offered.dispute}
                      onOpen={setDialog}
                      className="h-11 flex-1"
                    />
                  </div>
                ),
              }
            : feedback.state === "open"
              ? {
                  rows: 1,
                  children: <FeedbackBar onLeave={() => feedbackLeave.leave(feedback)} />,
                }
              : undefined
        }
      />
      {feedbackLeave.dialog}
      <CancelTradeDialog
        tradeId={trade.id}
        listingId={trade.listingId}
        side={side}
        part={trade.parts[side]}
        name={partyName(counterparty)}
        open={dialog === "cancel"}
        onOpenChange={(open) => setDialog(open ? "cancel" : null)}
      />
      <RequestCancelDialog
        tradeId={trade.id}
        listingId={trade.listingId}
        name={partyName(counterparty)}
        reason={cancelling.askReason}
        sent={sent}
        open={dialog === "request"}
        onOpenChange={(open) => setDialog(open ? "request" : null)}
      />
      <AgreeCancelDialog
        tradeId={trade.id}
        listingId={trade.listingId}
        name={partyName(counterparty)}
        side={side}
        posterPart={trade.parts.from}
        sent={sent}
        disputed={trade.state.status === "disputed"}
        open={dialog === "agree"}
        onOpenChange={(open) => setDialog(open ? "agree" : null)}
      />
      <OpenDisputeDialog
        tradeId={trade.id}
        listingId={trade.listingId}
        deadline={trade.deadlineAt}
        owed={trade.parts[otherSide(side)]}
        open={dialog === "dispute"}
        onOpenChange={(open) => setDialog(open ? "dispute" : null)}
      />
    </>
  );
}

// what the viewer's Cancel does, and "recording" while it waits on the drain
type CancelChoice = "now" | "ask" | "recording" | null;

/**
 * What the viewer's Cancel does, judged as the server would: cancels at
 * once, asks the other party, waits on an arrival the drain is recording
 * (which it would clear a request over), or nothing, including while a
 * request waits, whose card stands in for it. Also why the viewer has to
 * ask, and which answers a waiting request takes from them.
 */
function cancelOptions(state: TradeState, side: TradeSide, facts: PartyFacts) {
  const allows = (event: PartyEvent) => partyAction(state, event, facts).ok;
  const request = cancelRequestOf(state);
  const alone = partyAction(state, { type: "cancel", by: side }, facts);
  // what the viewer could do once the drain records an arrival, which may clear a request
  const settled = { ...facts, arrived: false };
  const later = facts.arrived && cancelMode(state, side, settled) !== null;
  const askReason: CancelAskReason =
    state.status === "disputed"
      ? "disputed"
      : !alone.ok && alone.reason === "payment_due"
        ? "payment_due"
        : "already_started";
  const cancel: CancelChoice =
    request === null ? (cancelMode(state, side, facts) ?? (later ? "recording" : null)) : null;
  return {
    request,
    cancel,
    askReason,
    withdraw: allows({ type: "withdraw_cancel", by: side }),
    decline: allows({ type: "decline_cancel", by: side }),
    agree: allows({ type: "agree_cancel", by: side }),
    agreeLater: facts.arrived && partyAction(state, { type: "agree_cancel", by: side }, settled).ok,
  };
}

/**
 * The strip under the transfers: the one thing the viewer still has to do
 * there, beside their actions from tablet width. A viewer who sends
 * objekts reads what to send; one who only pays reads what to pay; the
 * payment row's Confirm received is its recipient's instruction.
 */
function ActionStrip({
  trade,
  side,
  counterparty,
  owing,
  waiting,
  children,
}: {
  trade: Trade;
  side: TradeSide;
  counterparty: TradeParty;
  owing: boolean;
  /** how many of the viewer's objekts are still to send */
  waiting: number;
  /** the actions, or nothing when none apply */
  children: ReactNode;
}) {
  const name = partyName(counterparty);
  const arrived = trade.items.some((item) => item.sender === side && item.status === "arrived");
  const sends = owing && (waiting > 0 || arrived);
  // a payment the viewer still pays, beside their objekts or alone
  const payment =
    trade.payment?.status === "waiting" &&
    trade.payment.sender === side &&
    trade.stage === "trade" &&
    !trade.deadlinePassed
      ? trade.payment
      : null;
  const pay =
    payment === null
      ? null
      : {
          name,
          amount: formatAmount(payment.amount, payment.currency),
          appName: env.VITE_APP_NAME,
        };
  const lines = sends || pay !== null;
  if (!lines && !children) return null;

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-3 border-t border-border bg-muted/40 px-4 py-3",
        // the actions move to the phone bar, which would leave the strip empty
        !lines && "max-md:hidden",
      )}
    >
      <div className="flex min-w-0 flex-[1_1_18rem] flex-col gap-1 text-sm wrap-anywhere text-muted-foreground">
        {/* one sentence: what the viewer still sends, pays, or both */}
        {owing && waiting > 0 ? (
          <p>
            {counterparty.cosmoUsername === null
              ? m.trade_page_send_no_cosmo({
                  count: waiting,
                  name,
                  appName: env.VITE_APP_NAME,
                })
              : pay === null
                ? m.trade_page_send({ count: waiting, name })
                : m.trade_page_send_pay({ count: waiting, ...pay })}
          </p>
        ) : pay !== null ? (
          <p>{m.trade_page_payment_pay(pay)}</p>
        ) : (
          sends && <p>{m.trade_page_send_arrived()}</p>
        )}
      </div>
      {children}
    </div>
  );
}

/**
 * Cancel and Open dispute, each only where the server would allow it.
 * Cancel shows disabled while a transfer the drain hasn't recorded holds
 * back a request, which it would clear.
 */
function PartyActions({
  cancel,
  dispute,
  onOpen,
  className,
}: {
  cancel: CancelChoice;
  dispute: boolean;
  onOpen: (dialog: "cancel" | "request" | "dispute") => void;
  className?: string;
}) {
  return (
    <>
      {cancel !== null && (
        <Button
          variant="outline"
          className={className}
          disabled={cancel === "recording"}
          title={cancel === "recording" ? m.trade_error_trade_transfer_pending() : undefined}
          onClick={() => onOpen(cancel === "now" ? "cancel" : "request")}
        >
          <IconX />
          {m.trade_page_cancel()}
        </Button>
      )}
      {dispute && (
        <Button variant="destructive" className={className} onClick={() => onOpen("dispute")}>
          <IconFlag />
          {m.trade_page_dispute_open()}
        </Button>
      )}
    </>
  );
}

/**
 * Copies the other party's COSMO ID, which is who the viewer sends to in
 * the COSMO app. It only says so once the copy worked.
 */
function CopyCosmoId({ username, className }: { username: string; className?: string }) {
  const [, copy] = useCopyToClipboard();

  return (
    <Button
      variant="outline"
      className={className}
      onClick={async () => {
        if (await copy(username)) {
          toast.success(m.toast_copied_clipboard());
        } else {
          toast.error(m.trade_page_copy_failed({ username }));
        }
      }}
    >
      <IconCopy />
      {m.trade_page_copy()}
    </Button>
  );
}
