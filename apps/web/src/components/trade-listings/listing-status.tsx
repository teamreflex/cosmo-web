import { m } from "@/i18n/messages";
import {
  formatClaimerOfferRefusal,
  formatTokenRefusal,
} from "@/lib/client/errors/trades";
import {
  formatAmount,
  namedItem,
  objektName,
  posterName,
  ratioText,
} from "@/lib/client/trade-listings";
import { type AcceptPayment, acceptPayment } from "@/lib/client/trades";
import { env } from "@/lib/env/client";
import { offeredTokenRefusalsQuery } from "@/lib/queries/trade-listings";
import {
  type BusyHold,
  type EndedOffer,
  type ListingFeedItem,
  type ListingOfferer,
  poolItems,
  refusedOfferToken,
  takenPick,
  type TradeListing,
  type TradeRatio,
} from "@/lib/universal/trade-listings";
import type { CounterParent } from "@/lib/universal/trades";
import { cn } from "@/lib/utils";
import type { TradeSide } from "@apollo/database/web/types";
import { otherSide } from "@apollo/trades/lifecycle";
import type { TradePayment } from "@apollo/trades/payment";
import { CLAIM_WINDOW, OFFER_WINDOW } from "@apollo/trades/timers";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconArrowRight,
  IconArrowsExchange,
  IconClock,
  IconFlag,
  IconHourglassEmpty,
  IconInfoCircle,
  IconRefresh,
  IconX,
} from "@tabler/icons-react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  type PropsWithChildren,
  type ReactNode,
  Suspense,
  useId,
  useState,
} from "react";
import { ErrorBoundary } from "react-error-boundary";
import Countdown, { Ticker } from "../misc/countdown";
import ListingCounterSheet from "../trades/listing-counter-sheet";
import OfferActionDialog, {
  type OfferAction,
  type OfferKind,
} from "../trades/offer-action-dialog";
import type { OfferButton } from "../trades/offer-view";
import { Alert, AlertDescription, AlertTitle } from "../ui/alert";
import { Badge } from "../ui/badge";
import { Button, buttonVariants } from "../ui/button";
import ObjektStrip from "./objekt-strip";
import { Eyebrow } from "./side-heading";

/**
 * The header's status: a line saying where the listing stands, and below it
 * a quieter line of detail. From tablet width it right-aligns at the
 * header's far end; phones stack it under the title, left-aligned.
 */
export function Status({ children }: PropsWithChildren) {
  return (
    <div className="flex min-w-0 flex-1 basis-70 flex-col gap-1 text-sm md:items-end md:text-right">
      {children}
    </div>
  );
}

/**
 * A card for a trade or an offer from the listing, under the header for
 * the viewer with one and on the poster's Offers tab: an icon, a title and
 * any detail beside it, a time at the far end, the body, then the actions
 * on a footer strip.
 */
export function StateCard({
  tone,
  icon,
  title,
  meta,
  time,
  actions,
  children,
}: {
  tone: "trade" | "offer" | "paused";
  icon: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  time?: ReactNode;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        "flex flex-col overflow-clip rounded-lg border bg-card text-sm",
        tone === "trade" && "border-cosmo/50",
        tone === "offer" && "border-sky-500/40",
        tone === "paused" && "border-amber-500/40",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 border-b border-border/60 px-4 py-3">
        <span
          className={cn(
            "[&_svg]:size-4.5",
            tone === "trade" && "text-cosmo dark:text-cosmo-text",
            tone === "offer" && "text-sky-700 dark:text-sky-400",
            tone === "paused" && "text-amber-700 dark:text-amber-500",
          )}
        >
          {icon}
        </span>
        <h2 className="min-w-0 font-semibold">{title}</h2>
        {meta}
        {time !== undefined && (
          <span className="ms-auto text-xs text-muted-foreground tabular-nums">
            {time}
          </span>
        )}
      </div>
      <div className="flex flex-col gap-3 px-4 py-3.5">{children}</div>
      <div className="flex flex-wrap gap-2 border-t border-border/60 bg-muted/30 px-4 py-3">
        {actions}
      </div>
    </section>
  );
}

/**
 * How long a trade or an offer has left, "31h 12m left".
 */
export function TimeLeft({ deadline }: { deadline: Date }) {
  return (
    <ParaglideMessage
      message={m.listing_detail_time_left}
      inputs={{ left: "" }}
      markup={{ time: () => <Countdown deadline={deadline} /> }}
    />
  );
}

/**
 * The claimer's live trade from the listing: how long it has left, its
 * size and what to send to whom, or that a dispute froze it, with the way
 * to the trade.
 */
export function ClaimerCard({
  listing,
  tradeId,
  deadlineAt,
  size,
}: {
  listing: TradeListing;
  tradeId: string;
  deadlineAt: Date | null;
  size: TradeRatio;
}) {
  const poster = posterName(listing);

  return (
    <StateCard
      tone={deadlineAt === null ? "paused" : "trade"}
      icon={deadlineAt === null ? <IconFlag /> : <IconArrowsExchange />}
      title={m.listing_detail_claimer_trading({ poster })}
      time={
        deadlineAt === null ? undefined : <TimeLeft deadline={deadlineAt} />
      }
      actions={
        <TradeLink tradeId={tradeId}>
          {m.listing_detail_go_to_trade()}
        </TradeLink>
      }
    >
      <p className="flex flex-col gap-1">
        <span>
          <ParaglideMessage
            message={m.listing_detail_claimer_size}
            inputs={{
              ratio: ratioText(size),
            }}
            markup={{
              ratio: ({ children }) => (
                <span className="font-semibold">{children}</span>
              ),
            }}
          />{" "}
          {deadlineAt === null
            ? m.listing_detail_claim_disputed()
            : claimerNext(size, poster)}
        </span>
        <span className="text-muted-foreground">
          {m.listing_detail_claimer_more()}
        </span>
      </p>
    </StateCard>
  );
}

/**
 * What a claimer still has to do, worded by what they send: objekts in the
 * COSMO app, a payment outside Apollo, or both.
 */
function claimerNext(size: TradeRatio, poster: string) {
  const appName = env.VITE_APP_NAME;
  const paid = size.payment?.sender === "to" ? size.payment : null;
  if (paid === null) {
    return m.listing_detail_claimer_body({ count: size.get, poster, appName });
  }
  const amount =
    paid.amount === null
      ? m.listing_payment_your_offer()
      : formatAmount(paid.amount, paid.currency);
  return size.get === 0
    ? m.listing_detail_claimer_pay({ poster, amount, appName })
    : m.listing_detail_claimer_body_pay({
        count: size.get,
        poster,
        amount,
        appName,
      });
}

type OffererProps = {
  listing: TradeListing;
  offer: Extract<ListingOfferer, { proposedBy: "to" }>;
};

/**
 * The viewer's pending offer on the listing: how long the poster has to
 * answer it, both sides' objekts and its payment, that nothing is held meanwhile, and a
 * pick another trade has since taken, which stops the poster accepting it.
 * View opens the offer, and Withdraw ends it after asking. Once it's past
 * its expiry it says so and can't be withdrawn, until trade-timers closes
 * it and the viewer can send another.
 */
export function OffererCard(props: OffererProps) {
  return (
    <Ticker fallback={<OffererState {...props} expired={false} />}>
      {(now) => (
        <OffererState
          {...props}
          expired={props.offer.expiresAt.getTime() <= now.getTime()}
        />
      )}
    </Ticker>
  );
}

function OffererState({
  listing,
  offer: { tradeId, expiresAt, picks, given, payment, parent },
  expired,
}: OffererProps & { expired: boolean }) {
  const [withdrawing, setWithdrawing] = useState(false);
  const poster = posterName(listing);
  // a counter to the poster's counter, which the card and Withdraw name as one
  const counter = parent !== null;
  const taken = takenPick(picks, listing);

  return (
    <StateCard
      tone={expired ? "paused" : "offer"}
      icon={expired ? <IconHourglassEmpty /> : <IconClock />}
      title={
        expired
          ? (counter
              ? m.listing_detail_offer_expired_title_counter
              : m.listing_detail_offer_expired_title)()
          : m.listing_detail_offerer_waiting({ poster })
      }
      time={expired ? undefined : <TimeLeft deadline={expiresAt} />}
      actions={
        <>
          <TradeLink tradeId={tradeId}>
            {(counter
              ? m.trade_page_offer_view_counter
              : m.listing_detail_view_offer)()}
          </TradeLink>
          {!expired && (
            <>
              <Button
                variant="outline"
                className="max-md:h-11"
                onClick={() => setWithdrawing(true)}
              >
                {m.trade_page_offer_withdraw()}
              </Button>
              <OfferActionDialog
                tradeId={tradeId}
                items={[]}
                action="withdraw"
                name={poster}
                listingId={listing.id}
                kind={counter ? "counter" : "offer"}
                open={withdrawing}
                onOpenChange={setWithdrawing}
              />
            </>
          )}
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <ObjektStrip items={picks} />
        <span className="text-muted-foreground tabular-nums">
          {ratioText({ give: picks.length, get: given.length, payment })}
        </span>
        <ObjektStrip items={given} />
      </div>
      {!expired && taken !== null && (
        <Alert role="status" variant="warning">
          <IconAlertTriangle />
          <AlertTitle>
            {m.listing_detail_offer_pick_taken_title({
              objekt: objektName(taken.collection, taken.attributes),
            })}
          </AlertTitle>
          <AlertDescription>
            {(counter
              ? m.listing_detail_offer_pick_taken_body_counter
              : m.listing_detail_offer_pick_taken_body)({ poster })}
          </AlertDescription>
        </Alert>
      )}
      <p className="text-muted-foreground">
        {expired
          ? m.listing_detail_offerer_expired({ poster })
          : m.listing_detail_offerer_wait()}
      </p>
    </StateCard>
  );
}

type PosterCounterProps = {
  listing: TradeListing;
  counter: Extract<ListingOfferer, { proposedBy: "from" }>;
};

/**
 * The poster's counter to the viewer's offer, which waits on the viewer: both sides, how long they
 * have to answer it, and why they can't accept it now when they can't.
 * Once it's past its expiry it says so and can't be answered, until trade-timers closes it.
 */
export function PosterCounterCard(props: PosterCounterProps) {
  return (
    <Ticker fallback={<PosterCounterState {...props} expired={false} />}>
      {(now) => (
        <PosterCounterState
          {...props}
          expired={props.counter.expiresAt.getTime() <= now.getTime()}
        />
      )}
    </Ticker>
  );
}

// the claimer's title for the poster's counter, a new counter when it answers their own counter
const posterCounterTitles = {
  offer: m.listing_detail_poster_counter_title,
  counter: m.listing_detail_poster_counter_title_again,
} satisfies Record<
  CounterParent["kind"],
  (inputs: { poster: string }) => string
>;

function PosterCounterState({
  listing,
  counter,
  expired,
}: PosterCounterProps & { expired: boolean }) {
  const reasonId = useId();
  const poster = posterName(listing);
  const { refusal } = counter;

  return (
    <StateCard
      tone={expired || refusal !== null ? "paused" : "offer"}
      icon={expired ? <IconHourglassEmpty /> : <IconArrowsExchange />}
      title={
        expired
          ? m.listing_detail_counter_expired_title({ poster })
          : posterCounterTitles[counter.parent.kind]({ poster })
      }
      time={expired ? undefined : <TimeLeft deadline={counter.expiresAt} />}
      actions={
        <>
          <TradeLink tradeId={counter.tradeId} variant="outline">
            {m.trade_page_offer_view_counter()}
          </TradeLink>
          <OfferAnswer
            listingId={listing.id}
            offer={counter}
            name={poster}
            kind="poster_counter"
            payment={acceptPayment(counter.parts.to, counter.parts.from)}
            answerable={!expired}
            reasonId={refusal === null ? undefined : reasonId}
          />
        </>
      }
    >
      <OfferSides
        offer={counter}
        viewer="to"
        dimmed={
          refusal === null
            ? null
            : (refusedOfferToken(refusal, counter)?.tokenId ?? null)
        }
      />
      {!expired && refusal !== null && (
        <Alert role="status" variant="warning">
          <IconAlertTriangle />
          <AlertTitle id={reasonId}>
            {formatClaimerOfferRefusal(refusal, counter)}
          </AlertTitle>
        </Alert>
      )}
      <p className="text-muted-foreground">
        {expired ? (
          m.listing_detail_counter_expired_body({
            hours: OFFER_WINDOW / 3_600_000,
          })
        ) : (
          <ParaglideMessage
            message={m.trade_page_offer_accept_note}
            inputs={{ hours: CLAIM_WINDOW / 3_600_000 }}
            markup={{
              b: ({ children }) => (
                <span className="font-semibold">{children}</span>
              ),
            }}
          />
        )}
      </p>
    </StateCard>
  );
}

/**
 * The answers to a pending offer or counter on a listing that waits on the viewer: Decline and
 * Accept, which ask first, and Counter, which opens the counter sheet.
 * Accept is off while `reasonId` names the alert saying why it would be refused now, and an offer
 * past its expiry (`answerable` false) has no answers.
 */
export function OfferAnswer({
  listingId,
  offer,
  name,
  kind,
  payment,
  answerable,
  reasonId,
}: {
  listingId: string;
  offer: {
    tradeId: string;
    picks: ListingFeedItem[];
    given: ListingFeedItem[];
  };
  /** the other party */
  name: string;
  kind: OfferKind;
  payment: AcceptPayment | null;
  answerable: boolean;
  reasonId: string | undefined;
}) {
  const [dialog, setDialog] = useState<OfferButton | null>(null);
  const items = [...offer.picks, ...offer.given].map(namedItem);

  return (
    <>
      {answerable && (
        <>
          <Button
            variant="outline"
            className="max-md:h-11"
            onClick={() => setDialog("decline")}
          >
            {m.trade_page_offer_decline()}
          </Button>
          <Button
            variant="outline"
            className="max-md:h-11"
            onClick={() => setDialog("counter")}
          >
            {m.trade_page_offer_counter()}
          </Button>
          <Button
            variant="cosmo"
            className="max-md:h-11 data-disabled:pointer-events-none data-disabled:opacity-50"
            disabled={reasonId !== undefined}
            focusableWhenDisabled
            aria-describedby={reasonId}
            onClick={() => setDialog("accept")}
          >
            {m.trade_page_offer_accept()}
          </Button>
        </>
      )}
      {(["accept", "decline"] satisfies OfferAction[]).map((action) => (
        <OfferActionDialog
          key={action}
          tradeId={offer.tradeId}
          items={items}
          action={action}
          name={name}
          listingId={listingId}
          linkTrade
          payment={payment}
          kind={kind}
          open={dialog === action}
          onOpenChange={(open) => setDialog(open ? action : null)}
        />
      ))}
      <ListingCounterSheet
        tradeId={offer.tradeId}
        name={name}
        counter={kind !== "offer"}
        account={null}
        open={dialog === "counter"}
        onOpenChange={(open) => setDialog(open ? "counter" : null)}
      />
    </>
  );
}

/**
 * Both sides of an offer or counter on a listing as `viewer` sees them, what the other party sends
 * beside what the viewer does.
 */
export function OfferSides({
  offer,
  viewer,
  dimmed,
}: {
  offer: {
    picks: ListingFeedItem[];
    given: ListingFeedItem[];
    payment: TradePayment | null;
  };
  viewer: TradeSide;
  /** the objekt the offer's refusal names */
  dimmed: number | null;
}) {
  const sides = { from: offer.picks, to: offer.given };
  const theirs = otherSide(viewer);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <OfferSide
        tone="want"
        title={m.listing_poster_offer_they_send()}
        items={sides[theirs]}
        payment={offer.payment?.sender === theirs ? offer.payment : null}
        dimmed={dimmed}
      />
      <OfferSide
        tone="have"
        title={m.listing_poster_offer_you_send()}
        items={sides[viewer]}
        payment={offer.payment?.sender === viewer ? offer.payment : null}
        dimmed={dimmed}
      />
    </div>
  );
}

/**
 * One side of an offer or counter under its label: "They send" in the want colour, "You send" in
 * the have colour, each objekt with its serial, and the payment that side sends for every unit,
 * in its own currency.
 */
function OfferSide({
  tone,
  title,
  items,
  payment,
  dimmed,
}: {
  tone: "have" | "want";
  title: string;
  items: ListingFeedItem[];
  payment: TradePayment | null;
  dimmed: number | null;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Eyebrow tone={tone}>{title}</Eyebrow>
      {items.length > 0 && (
        <ObjektStrip items={items} captions dimmed={dimmed} />
      )}
      {payment !== null && (
        <p className="flex items-center gap-2 text-sm">
          <Badge variant="outline">{m.listing_detail_kind_payment()}</Badge>
          <span className="font-semibold tabular-nums">
            {formatAmount(payment.amount, payment.currency)}
          </span>
        </p>
      )}
    </div>
  );
}

/**
 * Where a claimer goes for their trade or offer from the listing.
 */
function TradeLink({
  tradeId,
  variant = "default",
  children,
}: {
  tradeId: string;
  variant?: "default" | "outline";
  children: string;
}) {
  return (
    <Link
      to="/trade/$id"
      params={{ id: tradeId }}
      className={cn(buttonVariants({ variant }), "max-md:h-11")}
    >
      {children}
      <IconArrowRight />
    </Link>
  );
}

/**
 * How the viewer's latest offer or counter on the listing, or the poster's counter to it, ended,
 * over the picker they can send another from.
 */
export function EndedOfferAlert({
  listing,
  ended,
}: {
  listing: TradeListing;
  ended: EndedOffer;
}) {
  const poster = posterName(listing);
  if (ended.proposedBy === "from") {
    switch (ended.status) {
      case "withdrawn":
        return (
          <Alert role="status">
            <IconArrowBackUp />
            <AlertTitle>
              {m.listing_detail_counter_withdrawn_title({ poster })}
            </AlertTitle>
            <AlertDescription>
              {m.listing_detail_offer_again()}
            </AlertDescription>
          </Alert>
        );
      case "expired":
        return (
          <Alert role="status">
            <IconClock />
            <AlertTitle>
              {m.listing_detail_counter_expired_title({ poster })}
            </AlertTitle>
            <AlertDescription>
              {m.listing_detail_counter_expired_body({
                hours: OFFER_WINDOW / 3_600_000,
              })}
            </AlertDescription>
          </Alert>
        );
      case "stale":
        return (
          <Alert role="status">
            <IconRefresh />
            <AlertTitle>
              {m.listing_detail_counter_stale_title({ poster })}
            </AlertTitle>
            <AlertDescription>
              {m.listing_detail_offer_stale_body_counter()}
            </AlertDescription>
          </Alert>
        );
    }
  }
  const { counter } = ended;
  switch (ended.status) {
    case "declined":
      return (
        <Alert role="status">
          <IconX />
          <AlertTitle>
            {(counter
              ? m.listing_detail_offer_declined_title_counter
              : m.listing_detail_offer_declined_title)({ poster })}
          </AlertTitle>
          <AlertDescription>{m.listing_detail_offer_again()}</AlertDescription>
        </Alert>
      );
    case "expired":
      return (
        <Alert role="status">
          <IconClock />
          <AlertTitle>
            {(counter
              ? m.listing_detail_offer_expired_title_counter
              : m.listing_detail_offer_expired_title)()}
          </AlertTitle>
          <AlertDescription>
            {m.listing_detail_offer_expired_body({
              poster,
              hours: OFFER_WINDOW / 3_600_000,
            })}
          </AlertDescription>
        </Alert>
      );
    case "stale":
      return (
        <Alert role="status">
          <IconRefresh />
          <AlertTitle>
            {(counter
              ? m.listing_detail_offer_stale_title_counter
              : m.listing_detail_offer_stale_title)()}
          </AlertTitle>
          <AlertDescription>
            {(counter
              ? m.listing_detail_offer_stale_body_counter
              : m.listing_detail_offer_stale_body)()}
          </AlertDescription>
        </Alert>
      );
  }
}

/**
 * Why the page changed under the viewer's last Accept or offer: another
 * trade took a pool objekt they picked, or the poster changed the listing.
 */
export type Notice = "lost_race" | "updated";

/**
 * The full-width strip under the header that says so.
 */
export function NoticeStrip({ notice }: { notice: Notice }) {
  return notice === "lost_race" ? (
    <Alert role="status">
      <IconInfoCircle />
      <AlertTitle>{m.listing_detail_lost_race_title()}</AlertTitle>
      <AlertDescription>{m.listing_detail_lost_race_body()}</AlertDescription>
    </Alert>
  ) : (
    <Alert role="status">
      <IconRefresh />
      <AlertTitle>{m.listing_detail_updated_title()}</AlertTitle>
      <AlertDescription>{m.listing_detail_updated_body()}</AlertDescription>
    </Alert>
  );
}

/**
 * The strip under the header of the poster's own open listing while their
 * side stops every claim, naming each objekt that's the cause at `address`,
 * the account the listing is posted from.
 */
export function BlockedAlert({
  listing,
  address,
}: {
  listing: TradeListing;
  address: string;
}) {
  const fallback = <p>{m.listing_detail_poster_blocked_body()}</p>;

  // a buy listing offers no objekts, so only the poster's account stops it
  if (listing.units.kind === "buy") {
    return (
      <Alert role="status" variant="warning">
        <IconAlertTriangle />
        <AlertTitle>{m.listing_detail_poster_blocked_title()}</AlertTitle>
      </Alert>
    );
  }
  return (
    <Alert role="status" variant="warning">
      <IconAlertTriangle />
      <AlertTitle>{m.listing_detail_poster_blocked_title()}</AlertTitle>
      <AlertDescription>
        <ErrorBoundary fallback={fallback}>
          <Suspense fallback={fallback}>
            <BlockedReasons listing={listing} address={address} />
          </Suspense>
        </ErrorBoundary>
        <p>{m.listing_detail_poster_blocked_fix()}</p>
      </AlertDescription>
    </Alert>
  );
}

function BlockedReasons({
  listing,
  address,
}: {
  listing: TradeListing;
  address: string;
}) {
  const { data: refusals } = useSuspenseQuery(
    offeredTokenRefusalsQuery(
      address,
      poolItems(listing).map((item) => item.tokenId),
    ),
  );
  const reasons = poolItems(listing).flatMap((item) => {
    const reason = refusals.get(item.tokenId);
    // an objekt in a trade is busy rather than at fault, so it isn't named
    return reason === undefined || reason === "live"
      ? []
      : [
          formatTokenRefusal(reason, {
            objekt: objektName(item.collection, item.attributes),
            serial: item.serial ?? 0,
          }),
        ];
  });

  return reasons.length > 0 ? (
    <ul>
      {reasons.map((reason) => (
        <li key={reason}>{reason}</li>
      ))}
    </ul>
  ) : (
    <p>{m.listing_detail_poster_blocked_body()}</p>
  );
}

const busyTitles = {
  pool: {
    poster: m.listing_poster_busy_title,
    viewer: m.listing_detail_busy_title,
  },
  units: {
    poster: m.listing_poster_busy_title_buying,
    viewer: m.listing_detail_busy_title_buying,
  },
  wants: {
    poster: m.listing_poster_busy_title_wants,
    viewer: m.listing_detail_busy_title_wants,
  },
} satisfies Record<BusyHold, Record<"poster" | "viewer", () => string>>;

/**
 * The strip saying trades hold so much of the listing (`held`) that nobody
 * can take it until one of them ends: to its poster, nothing they need to
 * fix, and to anyone else, when to come back. `reasonId` and `detailId`
 * describe a refused Accept.
 */
export function BusyAlert({
  poster = false,
  held,
  reasonId,
  detailId,
}: {
  poster?: boolean;
  held: BusyHold;
  reasonId?: string;
  detailId?: string;
}) {
  const title = busyTitles[held][poster ? "poster" : "viewer"]();
  return (
    <Alert role="status">
      <IconHourglassEmpty />
      <AlertTitle id={reasonId}>{title}</AlertTitle>
      <AlertDescription id={detailId}>
        {poster ? m.listing_poster_busy_body() : m.listing_detail_busy_body()}
      </AlertDescription>
    </Alert>
  );
}
