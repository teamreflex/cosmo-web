import { m } from "@/i18n/messages";
import {
  describeCounterDiff,
  offerSideText,
  partyName,
} from "@/lib/client/trade-listings";
import { itemName, offerRoles, tradeTimeFormat } from "@/lib/client/trades";
import { env } from "@/lib/env/client";
import { counterDiff } from "@/lib/universal/trade-listings";
import { offerKind, type TradeView } from "@/lib/universal/trades";
import { cn } from "@/lib/utils";
import type { TradeSide } from "@apollo/database/web/types";
import { CLAIM_WINDOW, OFFER_WINDOW } from "@apollo/trades/timers";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import {
  IconArrowBackUp,
  IconArrowsExchange,
  IconCheck,
  IconExchangeOff,
  IconHourglassEmpty,
  IconX,
} from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import Countdown from "../misc/countdown";
import { bold } from "../notifications/row-utils";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "../ui/alert";
import { Button, buttonVariants } from "../ui/button";
import { Timestamp } from "../ui/timestamp";
import type { OfferAction } from "./offer-action-dialog";

// a trade still on its offer's step 0, a direct offer, a counter or an offer on a listing, or ended there
export type OfferTrade = Extract<TradeView, { stage: "offer" }>;

// what a party can do with a pending offer: answer it in a confirmation, or counter it in a sheet
export type OfferButton = OfferAction | "counter";

const actionButtons = {
  decline: {
    variant: "outline",
    icon: IconX,
    label: m.trade_page_offer_decline,
  },
  counter: {
    variant: "outline",
    icon: IconArrowsExchange,
    label: m.trade_page_offer_counter,
  },
  accept: {
    variant: "cosmo",
    icon: IconCheck,
    label: m.trade_page_offer_accept,
  },
  withdraw: {
    variant: "outline",
    icon: IconArrowBackUp,
    label: m.trade_page_offer_withdraw,
  },
} as const satisfies Record<
  OfferButton,
  {
    variant: "outline" | "cosmo";
    icon: typeof IconX;
    label: () => string;
  }
>;

/**
 * The buttons that open each of a pending offer's confirmations, or the
 * counter sheet, in the order given.
 */
export function OfferActions({
  actions,
  onOpen,
  className,
}: {
  actions: OfferButton[];
  onOpen: (action: OfferButton) => void;
  className?: string;
}) {
  return actions.map((action) => {
    const { variant, icon: Icon, label } = actionButtons[action];
    return (
      <Button
        key={action}
        variant={variant}
        className={className}
        onClick={() => onOpen(action)}
      >
        <Icon />
        {label()}
      </Button>
    );
  });
}

// how a counter names what it answers, a first offer or another counter, to its answerer or others
const parentLines = {
  offer: {
    them: m.trade_page_offer_counter_them,
    of: m.trade_page_offer_counter_of,
  },
  counter: {
    them: m.trade_page_offer_counter_them_again,
    of: m.trade_page_offer_counter_of_again,
  },
};

/**
 * The strip under a pending offer's transfers. The side that didn't propose
 * it reads that nothing counts until they accept; its proposer, or staff,
 * read what was offered, when, and how long the other side has to answer.
 * A counter also links back to the offer or counter it answers.
 */
export function OfferStrip({
  trade,
  side,
  children,
}: {
  trade: OfferTrade;
  side: TradeSide | null;
  /** the viewer's actions, or nothing when none apply */
  children?: ReactNode;
}) {
  const { proposedBy, answeredBy, sender, recipient } = offerRoles(trade);
  const { parent } = trade;
  const counter = parent !== null;
  const parentLine =
    parent === null ? null : (
      <p className="text-xs text-muted-foreground">
        <ParaglideMessage
          message={
            parentLines[parent.kind][side === answeredBy ? "them" : "of"]
          }
          inputs={{ name: side === answeredBy ? sender : recipient }}
          markup={{
            ...bold,
            link: ({ children: label }) => (
              <Link
                to="/trade/$id"
                params={{ id: parent.id }}
                className="text-cosmo hover:underline dark:text-cosmo-text"
              >
                {label}
              </Link>
            ),
          }}
        />
      </p>
    );

  if (side === answeredBy) {
    return (
      <div className="flex flex-wrap items-center gap-3 border-t border-border bg-muted/40 px-4 py-3">
        <div className="flex min-w-0 flex-[1_1_18rem] flex-col gap-0.5 wrap-anywhere">
          <p className="text-sm text-muted-foreground">
            <ParaglideMessage
              message={m.trade_page_offer_accept_note}
              inputs={{ hours: CLAIM_WINDOW / 3_600_000 }}
              markup={bold}
            />
          </p>
          {parentLine}
        </div>
        {children}
      </div>
    );
  }

  const counts = {
    give: trade.items.filter((item) => item.sender === proposedBy).length,
    get: trade.items.filter((item) => item.sender === answeredBy).length,
  };
  // only an offer on a listing, or a counter to one, carries a payment
  const { payment } = trade;
  const terms = payment !== null && {
    give: offerSideText(
      counts.give,
      payment.sender === proposedBy ? payment : null,
    ),
    get: offerSideText(
      counts.get,
      payment.sender === answeredBy ? payment : null,
    ),
  };
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-amber-500/40 bg-amber-500/10 px-4 py-3">
      <div className="flex min-w-0 flex-[1_1_18rem] flex-col gap-0.5 text-sm wrap-anywhere">
        <p className="font-medium">
          {terms !== false
            ? side === proposedBy
              ? (counter
                  ? m.trade_page_offer_terms_counter_you
                  : m.trade_page_offer_terms_you)({
                  name: recipient,
                  ...terms,
                })
              : (counter
                  ? m.trade_page_offer_terms_counter_staff
                  : m.trade_page_offer_terms_staff)({
                  sender,
                  recipient,
                  ...terms,
                })
            : side === proposedBy
              ? (counter
                  ? m.trade_page_offer_waiting_counter_you
                  : m.trade_page_offer_waiting_you)({
                  name: recipient,
                  ...counts,
                })
              : (counter
                  ? m.trade_page_offer_waiting_counter_staff
                  : m.trade_page_offer_waiting_staff)({
                  sender,
                  recipient,
                  ...counts,
                })}
        </p>
        <p className="text-xs text-muted-foreground">
          <ParaglideMessage
            message={m.trade_page_offer_waiting_meta}
            inputs={{ sent: "", left: "" }}
            markup={{
              time: () => (
                <Timestamp
                  date={new Date(trade.expiresAt.getTime() - OFFER_WINDOW)}
                  format={tradeTimeFormat}
                />
              ),
              countdown: () => <Countdown deadline={trade.expiresAt} />,
            }}
          />
        </p>
        {parentLine}
      </div>
      {children}
    </div>
  );
}

/**
 * How a first offer's endings read, and a counter's, which name it as one.
 */
const endedCopies = {
  offer: {
    closedStaff: m.trade_page_offer_closed_staff,
    closedDeletion: m.trade_page_offer_closed_deletion,
    closedListing: m.trade_page_offer_closed_listing,
    declinedThem: m.trade_page_offer_declined_them,
    declinedYou: m.trade_page_offer_declined_you,
    declinedStaff: m.trade_page_offer_declined_staff,
    withdrawnYou: m.trade_page_offer_withdrawn_you,
    withdrawnThem: m.trade_page_offer_withdrawn_them,
    expiredYou: m.trade_page_offer_expired_you,
    expiredThem: m.trade_page_offer_expired_them,
    expiredNote: m.trade_page_offer_expired_note,
    staleNote: m.trade_page_offer_stale_note,
    staleEditedNote: m.trade_page_offer_stale_edited_note,
  },
  counter: {
    closedStaff: m.trade_page_offer_closed_staff_counter,
    closedDeletion: m.trade_page_offer_closed_deletion_counter,
    closedListing: m.trade_page_offer_closed_listing_counter,
    declinedThem: m.trade_page_offer_declined_counter_them,
    declinedYou: m.trade_page_offer_declined_counter_you,
    declinedStaff: m.trade_page_offer_declined_counter_staff,
    withdrawnYou: m.trade_page_offer_withdrawn_counter_you,
    withdrawnThem: m.trade_page_offer_withdrawn_counter_them,
    expiredYou: m.trade_page_offer_expired_counter_you,
    expiredThem: m.trade_page_offer_expired_counter_them,
    expiredNote: m.trade_page_offer_expired_note_counter,
    staleNote: m.trade_page_offer_stale_note_counter,
    staleEditedNote: m.trade_page_offer_stale_edited_note_counter,
  },
};

/**
 * How an offer ended before it was accepted, worded for the viewer, or in
 * the third person for staff: declined, withdrawn, closed by staff banning
 * a party (never saying who), by an account being deleted or by the
 * listing it offered on closing, countered (with what the counter swapped
 * and the way to it), expired, or stale (naming the objekt and whether it
 * left its holder's account or turned untransferable, or saying the poster
 * edited the listing). A counter's ending names it a counter.
 */
export function OfferEndedAlert({
  trade,
  side,
}: {
  trade: OfferTrade;
  side: TradeSide | null;
}) {
  const { proposedBy, answeredBy, sender, recipient } = offerRoles(trade);
  const copy = endedCopies[offerKind(trade)];

  if (trade.closer !== null) {
    return (
      <Alert>
        <IconX />
        <AlertTitle>
          {trade.closer === "staff"
            ? copy.closedStaff({ appName: env.VITE_APP_NAME })
            : trade.closer === "deletion"
              ? copy.closedDeletion()
              : copy.closedListing()}
        </AlertTitle>
      </Alert>
    );
  }

  switch (trade.state.status) {
    case "declined":
      return (
        <Alert>
          <IconX />
          <AlertTitle>
            {side === proposedBy
              ? copy.declinedThem({ name: recipient })
              : side === answeredBy
                ? copy.declinedYou({ name: sender })
                : copy.declinedStaff({ sender, recipient })}
          </AlertTitle>
          {side === proposedBy &&
            (trade.listingId === null || side === "to") && (
              <AlertDescription>
                <NewOfferNote trade={trade} side={side} />
              </AlertDescription>
            )}
        </Alert>
      );
    case "withdrawn":
      return (
        <Alert>
          <IconArrowBackUp />
          <AlertTitle>
            {side === proposedBy
              ? copy.withdrawnYou()
              : copy.withdrawnThem({ name: sender })}
          </AlertTitle>
          <AlertDescription>
            {side === answeredBy
              ? m.trade_page_offer_withdrawn_before_you()
              : m.trade_page_offer_withdrawn_before_them({ name: recipient })}
          </AlertDescription>
        </Alert>
      );
    case "countered":
      return <CounteredAlert trade={trade} side={side} />;
    case "expired":
      return (
        <Alert>
          <IconHourglassEmpty />
          <AlertTitle>
            {side === answeredBy
              ? copy.expiredYou()
              : copy.expiredThem({ name: recipient })}
          </AlertTitle>
          <AlertDescription>
            {copy.expiredNote({ hours: OFFER_WINDOW / 3_600_000 })}
          </AlertDescription>
        </Alert>
      );
    case "stale": {
      const stale = trade.events
        .flatMap(({ event }) => (event.type === "stale" ? [event] : []))
        .at(-1);
      // the poster edited the listing, which is always their (`from`) side
      if (stale?.reason === "edited") {
        return (
          <Alert variant="destructive">
            <IconExchangeOff />
            <AlertTitle>
              {side === "from"
                ? m.trade_page_offer_stale_edited_you()
                : m.trade_page_offer_stale_edited_them({
                    name: partyName(trade.parties.from),
                  })}
            </AlertTitle>
            <AlertDescription className="flex flex-col gap-1 text-pretty [&_p:not(:last-child)]:mb-0">
              <p>{copy.staleEditedNote()}</p>
              <NewOfferNote trade={trade} side={side} />
            </AlertDescription>
          </Alert>
        );
      }
      const item = trade.items.find(
        ({ tokenId }) => tokenId === stale?.tokenId,
      );
      return (
        <Alert variant="destructive">
          <IconExchangeOff />
          <AlertTitle>
            {item === undefined
              ? m.trade_page_offer_stale_unknown()
              : stale?.reason === "untransferable"
                ? m.trade_page_offer_stale_untransferable({
                    objekt: itemName(item),
                  })
                : item.sender === side
                  ? m.trade_page_offer_stale_yours({ objekt: itemName(item) })
                  : m.trade_page_offer_stale_theirs({
                      objekt: itemName(item),
                      name: partyName(trade.parties[item.sender]),
                    })}
          </AlertTitle>
          <AlertDescription className="flex flex-col gap-1 text-pretty [&_p:not(:last-child)]:mb-0">
            <p>{copy.staleNote()}</p>
            <NewOfferNote trade={trade} side={side} eitherParty />
          </AlertDescription>
        </Alert>
      );
    }
    default:
      return null;
  }
}

/**
 * Where a party to an ended offer can send a new one. On a listing only the claimer can, whoever
 * proposed it, so the poster's own counter never tells the poster to offer on their listing.
 * Off a listing it is the proposer, or with `eitherParty` either side, from Trade Matches.
 */
function NewOfferNote({
  trade,
  side,
  eitherParty = false,
}: {
  trade: OfferTrade;
  side: TradeSide | null;
  eitherParty?: boolean;
}) {
  const { listingId } = trade;
  const shown =
    listingId !== null
      ? side === "to"
      : eitherParty
        ? side !== null
        : side === trade.proposedBy;
  if (!shown) return null;
  return (
    <p>
      {listingId === null ? (
        m.trade_page_offer_new_from_matches()
      ) : (
        <ParaglideMessage
          message={m.trade_page_offer_new_from_listing}
          markup={{
            link: ({ children }) => (
              <Link
                to="/market/listing/$id"
                params={{ id: listingId }}
                className="text-cosmo hover:underline dark:text-cosmo-text"
              >
                {children}
              </Link>
            ),
          }}
        />
      )}
    </p>
  );
}

/**
 * How a countered first offer reads, and a countered counter, whose answerer sent a new counter.
 */
const counteredCopies = {
  offer: {
    you: m.trade_page_offer_countered_you,
    them: m.trade_page_offer_countered_them,
    noteYou: m.trade_page_offer_countered_note_you,
    noteThem: m.trade_page_offer_countered_note_them,
    noteStaff: m.trade_page_offer_countered_note_staff,
    noteAnswered: m.trade_page_offer_countered_note_answered,
  },
  counter: {
    you: m.trade_page_offer_countered_again_you,
    them: m.trade_page_offer_countered_again_them,
    noteYou: m.trade_page_offer_countered_note_you_counter,
    noteThem: m.trade_page_offer_countered_note_them_counter,
    noteStaff: m.trade_page_offer_countered_note_staff_counter,
    noteAnswered: m.trade_page_offer_countered_note_answered_counter,
  },
};

/**
 * The counter that ended an offer: what it swapped, as "@B countered: KimLip 103Z #00218 instead of
 * KimLip 101Z #00731", how many units and what amount a counter on a listing changed, what to do
 * about the counter while it waits for an answer, and the way to it, in the phone bar below tablet
 * width for a party.
 * A counter that was itself countered reads as its answerer sending a new counter.
 */
function CounteredAlert({
  trade,
  side,
}: {
  trade: OfferTrade;
  side: TradeSide | null;
}) {
  const { counter } = trade;
  const { proposedBy, answeredBy, sender, recipient } = offerRoles(trade);
  const { added, removed, units, amount } = counterChanges(trade);
  const swapped = added !== "" && removed !== "";
  const copy = counteredCopies[offerKind(trade)];

  return (
    <Alert className="border-cosmo/40 *:[svg]:text-cosmo dark:*:[svg]:text-cosmo-text">
      <IconArrowsExchange />
      <AlertTitle className="wrap-anywhere">
        {side === answeredBy
          ? swapped
            ? m.trade_page_offer_countered_you_swap({ added, removed })
            : copy.you()
          : swapped
            ? m.trade_page_offer_countered_them_swap({
                name: recipient,
                added,
                removed,
              })
            : copy.them({ name: recipient })}
      </AlertTitle>
      <AlertDescription className="flex flex-col gap-1 text-pretty [&_p:not(:last-child)]:mb-0">
        {!swapped && added !== "" && (
          <p>{m.trade_page_counter_added({ added })}</p>
        )}
        {!swapped && removed !== "" && (
          <p>{m.trade_page_counter_removed({ removed })}</p>
        )}
        {units !== null && <p>{m.trade_page_counter_units(units)}</p>}
        {amount !== null && <p>{m.trade_page_counter_amount(amount)}</p>}
        <p>
          {/* once the counter is answered or ended, its own page says how */}
          {counter !== null && !counter.pending
            ? copy.noteAnswered()
            : side === proposedBy
              ? copy.noteYou()
              : side === answeredBy
                ? copy.noteThem({ name: sender })
                : copy.noteStaff()}
        </p>
      </AlertDescription>
      {counter !== null && (
        <AlertAction className={cn(side !== null && "max-md:hidden")}>
          <CounterLink counterId={counter.id} />
        </AlertAction>
      )}
    </Alert>
  );
}

/**
 * What a counter changed against the offer it ended, named for the alert.
 * A counter on a listing is compared term by term (counterDiff()), a direct one by its objekts.
 */
function counterChanges({ items, counter, payment }: OfferTrade) {
  const terms = counter?.terms ?? null;
  if (terms === null) {
    const offered = new Set(items.map((item) => item.tokenId));
    const countered = new Set(counter?.items.map((item) => item.tokenId));
    return {
      added: (counter?.items ?? [])
        .filter((item) => !offered.has(item.tokenId))
        .map(itemName)
        .join(", "),
      removed: items
        .filter((item) => item.tokenId !== null && !countered.has(item.tokenId))
        .map(itemName)
        .join(", "),
      units: null,
      amount: null,
    };
  }
  const names = new Map(
    [...items, ...(counter?.items ?? [])].flatMap((item): [number, string][] =>
      item.tokenId === null ? [] : [[item.tokenId, itemName(item)]],
    ),
  );
  return describeCounterDiff(
    counterDiff(terms.offer, terms.counter),
    (tokenId) => names.get(tokenId),
    payment?.currency ?? null,
  );
}

// the way from a countered offer to its counter
export function CounterLink({
  counterId,
  className,
}: {
  counterId: string;
  className?: string;
}) {
  return (
    <Link
      to="/trade/$id"
      params={{ id: counterId }}
      className={cn(
        buttonVariants({ variant: "outline", size: "sm" }),
        "w-fit no-underline!",
        className,
      )}
    >
      {m.trade_page_offer_view_counter()}
    </Link>
  );
}
