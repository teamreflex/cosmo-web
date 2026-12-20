import { m } from "@/i18n/messages";
import { formatOfferRefusal } from "@/lib/client/errors/trades";
import { partyName, ratioText } from "@/lib/client/trade-listings";
import { acceptPayment } from "@/lib/client/trades";
import {
  isLiveTrade,
  type ListingOfferSummary,
  type ListingTrade,
  liveHolder,
  posterOffers,
  type PosterTab,
  posterTabs,
} from "@/lib/universal/trade-listings";
import { cn } from "@/lib/utils";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import {
  IconAlertTriangle,
  IconArrowsExchange,
  IconChevronRight,
  IconInbox,
} from "@tabler/icons-react";
import { getRouteApi, Link } from "@tanstack/react-router";
import { type ReactNode, useId, useState } from "react";
import FeedbackBadge from "../feedback/feedback-badge";
import Countdown from "../misc/countdown";
import { DisputeBadge, NextStepBadge, PausedTime } from "../trades/my-trades";
import OfferActionDialog from "../trades/offer-action-dialog";
import { EndedBadge, PartyAvatar, PartyLink } from "../trades/trade-header";
import { Alert, AlertTitle } from "../ui/alert";
import { Badge } from "../ui/badge";
import { Button, buttonVariants } from "../ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../ui/empty";
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs";
import { Timestamp } from "../ui/timestamp";
import { OfferAnswer, OfferSides, StateCard, TimeLeft } from "./listing-status";

const route = getRouteApi("/market/listing/$id");

const tabLabels = {
  listing: m.listing_poster_tab_listing,
  offers: m.listing_poster_tab_offers,
  trades: m.listing_poster_tab_trades,
} satisfies Record<PosterTab, () => string>;

/**
 * The poster's tabs on their own listing, each with its count, which keep
 * their place in the URL. Pending offers wait on the poster, so their count
 * stands out. Scrolls sideways on narrow phones.
 */
export function PosterTabBar({
  tabs,
  value,
}: {
  tabs: { tab: PosterTab; count: number }[];
  value: PosterTab;
}) {
  const navigate = route.useNavigate();

  return (
    <Tabs
      variant="navbar"
      value={value}
      onValueChange={(next) => {
        const picked = posterTabs.find((tab) => tab === next);
        if (picked !== undefined) {
          void navigate({
            search: (prev) => ({ ...prev, tab: picked }),
            replace: true,
            resetScroll: false,
          });
        }
      }}
    >
      <TabsList
        aria-label={m.listing_poster_tabs()}
        className="h-11 w-max border-none"
      >
        {tabs.map(({ tab, count }) => (
          <TabsTrigger key={tab} value={tab} className="flex-none px-3">
            {tabLabels[tab]()}
            {count > 0 && (
              <Badge
                variant={tab === "offers" ? "cosmo" : "secondary"}
                className="h-4.5 min-w-4.5 px-1 font-mono tabular-nums"
              >
                {count}
              </Badge>
            )}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

/**
 * The pending offers on the poster's listing, newest first, in two groups: those waiting on the
 * poster, then the poster's own counters waiting on their claimers.
 * The listing's trades name who holds a pick that stops one.
 */
export function PosterOffers({
  listingId,
  options,
  offers,
  trades,
}: {
  listingId: string;
  /** how many options the listing has */
  options: number;
  offers: ListingOfferSummary[];
  trades: ListingTrade[];
}) {
  const { received, sent } = posterOffers(offers);
  if (received.length === 0 && sent.length === 0) {
    return (
      <PanelEmpty
        icon={<IconInbox />}
        title={m.listing_poster_offers_empty()}
        body={m.listing_poster_offers_empty_body()}
      />
    );
  }
  return (
    <div className="flex flex-col gap-6">
      {received.length > 0 && (
        <OfferGroup
          title={m.listing_poster_offers_waiting({ count: received.length })}
        >
          {received.map((offer) => (
            <li key={offer.tradeId}>
              <OfferCard
                listingId={listingId}
                offer={offer}
                trades={trades}
                optionShown={options > 1}
              />
            </li>
          ))}
        </OfferGroup>
      )}
      {sent.length > 0 && (
        <OfferGroup
          title={m.listing_poster_offers_sent({ count: sent.length })}
        >
          {sent.map((offer) => (
            <li key={offer.tradeId}>
              <CounterCard
                listingId={listingId}
                offer={offer}
                optionShown={options > 1}
              />
            </li>
          ))}
        </OfferGroup>
      )}
    </div>
  );
}

function OfferGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="text-xxs font-medium tracking-widest text-muted-foreground uppercase">
        {title}
      </h3>
      <ul className="flex flex-col gap-3.5">{children}</ul>
    </section>
  );
}

/**
 * Who an offer is with and its terms at a glance, beside the card's title:
 * their rating, the option it gives on a listing with several, its ratio.
 */
function OfferMeta({
  offer,
  optionShown,
}: {
  offer: ListingOfferSummary;
  optionShown: boolean;
}) {
  return (
    <>
      {offer.claimer.user !== null && (
        <FeedbackBadge variant="full" rep={offer.claimer.rep} narrow />
      )}
      {optionShown && (
        <Badge variant="outline">
          {m.listing_option_label({ number: offer.option + 1 })}
        </Badge>
      )}
      <Badge variant="secondary" className="font-mono tabular-nums">
        {ratioText({
          give: offer.picks.length,
          get: offer.given.length,
          payment: offer.payment,
        })}
      </Badge>
    </>
  );
}

/**
 * The poster's own counter to a claimer's offer, waiting on the claimer:
 * both sides, how long it has left, the way to its trade and Withdraw,
 * which asks first.
 */
function CounterCard({
  listingId,
  offer,
  optionShown,
}: {
  listingId: string;
  offer: Extract<ListingOfferSummary, { proposedBy: "from" }>;
  optionShown: boolean;
}) {
  const [withdrawing, setWithdrawing] = useState(false);
  const { claimer } = offer;

  return (
    <StateCard
      tone="offer"
      icon={<PartyAvatar party={claimer} className="size-6 text-xs" />}
      title={<PartyLink party={claimer} />}
      meta={<OfferMeta offer={offer} optionShown={optionShown} />}
      time={
        <ParaglideMessage
          message={m.trade_page_offer_time_left}
          inputs={{ left: "" }}
          markup={{ time: () => <Countdown deadline={offer.expiresAt} /> }}
        />
      }
      actions={
        <>
          <Link
            to="/trade/$id"
            params={{ id: offer.tradeId }}
            className={cn(
              buttonVariants({ variant: "outline" }),
              "max-md:h-11",
            )}
          >
            {m.trade_page_offer_view_counter()}
          </Link>
          <Button
            variant="outline"
            className="max-md:h-11"
            onClick={() => setWithdrawing(true)}
          >
            {m.trade_page_offer_withdraw()}
          </Button>
          <OfferActionDialog
            tradeId={offer.tradeId}
            items={[]}
            action="withdraw"
            name={partyName(claimer)}
            listingId={listingId}
            kind="poster_counter"
            open={withdrawing}
            onOpenChange={setWithdrawing}
          />
        </>
      }
    >
      <OfferSides offer={offer} viewer="from" dimmed={null} />
      <p className="text-muted-foreground">
        {m.listing_poster_counter_waiting({ name: partyName(claimer) })}
      </p>
    </StateCard>
  );
}

/**
 * A pending offer waiting on the poster, the claimer's first or a counter to the poster's.
 * One that can't be accepted now says why and dims the objekt it names.
 */
function OfferCard({
  listingId,
  offer,
  trades,
  optionShown,
}: {
  listingId: string;
  offer: Extract<ListingOfferSummary, { proposedBy: "to" }>;
  trades: ListingTrade[];
  /** whether to name the listing's option the offer gives */
  optionShown: boolean;
}) {
  const reasonId = useId();
  const { claimer, refusal } = offer;
  const refusedToken =
    refusal !== null && "tokenId" in refusal ? refusal.tokenId : null;
  // the live trade from the listing that holds the pick a refusal names
  const holding =
    refusedToken === null ? undefined : liveHolder(refusedToken, trades);
  const holder = holding === undefined ? null : partyName(holding.claimer);

  return (
    <StateCard
      tone={refusal === null ? "offer" : "paused"}
      icon={<PartyAvatar party={claimer} className="size-6 text-xs" />}
      title={<PartyLink party={claimer} />}
      meta={<OfferMeta offer={offer} optionShown={optionShown} />}
      time={
        <ParaglideMessage
          message={m.trade_page_offer_time_left}
          inputs={{ left: "" }}
          markup={{ time: () => <Countdown deadline={offer.expiresAt} /> }}
        />
      }
      actions={
        <OfferAnswer
          listingId={listingId}
          offer={offer}
          name={partyName(claimer)}
          kind={offer.parentId === null ? "offer" : "counter"}
          payment={acceptPayment(offer.parts.from, offer.parts.to)}
          answerable
          reasonId={refusal === null ? undefined : reasonId}
        />
      }
    >
      <OfferSides offer={offer} viewer="from" dimmed={refusedToken} />
      {refusal !== null && (
        <Alert role="status" variant="warning">
          <IconAlertTriangle />
          <AlertTitle id={reasonId}>
            {formatOfferRefusal(refusal, offer, holder)}
          </AlertTitle>
        </Alert>
      )}
    </StateCard>
  );
}

/**
 * Every trade the poster's listing started, the live ones first, each
 * opening its trade.
 */
export function PosterTrades({ trades }: { trades: ListingTrade[] }) {
  const live = trades.filter(isLiveTrade);
  const finished = trades.filter((trade) => !isLiveTrade(trade));

  if (trades.length === 0) {
    return (
      <PanelEmpty
        icon={<IconArrowsExchange />}
        title={m.listing_poster_trades_empty()}
        body={m.listing_poster_trades_empty_body()}
      />
    );
  }
  return (
    <div className="flex flex-col gap-6">
      {live.length > 0 && (
        <TradeSection title={m.my_trades_tab_active()} trades={live} />
      )}
      {finished.length > 0 && (
        <TradeSection title={m.my_trades_tab_finished()} trades={finished} />
      )}
    </div>
  );
}

function TradeSection({
  title,
  trades,
}: {
  title: string;
  trades: ListingTrade[];
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="text-xxs font-medium tracking-widest text-muted-foreground uppercase">
        {title}
      </h2>
      <ul className="flex flex-col overflow-clip rounded-lg border bg-card text-sm">
        {trades.map((trade) => (
          <li
            key={trade.tradeId}
            className="border-border/60 transition-colors not-first:border-t hover:bg-secondary/50"
          >
            <TradeRow trade={trade} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * A trade from the listing: its claimer, its ratio, where it stands, and
 * how long it has left or the day it ended.
 */
function TradeRow({ trade }: { trade: ListingTrade }) {
  return (
    <Link
      to="/trade/$id"
      params={{ id: trade.tradeId }}
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 outline-none focus-visible:bg-secondary/50"
    >
      <PartyAvatar party={trade.claimer} className="size-7 text-xs" />
      <span
        className="min-w-28 flex-1 truncate font-medium sm:max-w-48"
        title={partyName(trade.claimer)}
      >
        {partyName(trade.claimer)}
      </span>
      <span className="font-mono text-xs text-muted-foreground tabular-nums">
        {ratioText({
          give: trade.tokenIds.length,
          get: trade.givenCount,
          payment: trade.payment,
        })}
      </span>
      <TradeState trade={trade} name={partyName(trade.claimer)} />
      <IconChevronRight
        aria-hidden
        className="size-4 shrink-0 text-muted-foreground"
      />
    </Link>
  );
}

/**
 * Where a trade stands for the poster, as My trades says it: a live one's
 * next step (what they still have to send, or that the claimer sends) and
 * the time it has left, a disputed one paused or under dispute with the
 * time it holds, or a finished one's ending and its day.
 */
function TradeState({
  trade,
  name,
}: {
  trade: ListingTrade;
  /** the claimer, as the row names them */
  name: string;
}) {
  switch (trade.status) {
    case "accepted":
      return (
        <>
          <NextStepBadge step={trade.nextStep} name={name} />
          <span className="ms-auto text-xs text-muted-foreground tabular-nums">
            <TimeLeft deadline={trade.deadlineAt} />
          </span>
        </>
      );
    case "disputed":
      return (
        <>
          <DisputeBadge dispute={trade.dispute} />
          <span className="ms-auto text-xs text-muted-foreground tabular-nums">
            <PausedTime deadline={trade.deadlineAt} dispute={trade.dispute} />
          </span>
        </>
      );
    case "completed":
    case "cancelled":
    case "timed_out":
      return (
        <>
          <EndedBadge status={trade.status} />
          <Timestamp
            date={trade.endedAt}
            format={{ month: "short", day: "numeric" }}
            className="ms-auto font-mono text-xs text-muted-foreground"
          />
        </>
      );
  }
}

function PanelEmpty({
  icon,
  title,
  body,
}: {
  icon: ReactNode;
  title: string;
  body: string;
}) {
  return (
    <Empty className="rounded-lg border">
      <EmptyHeader>
        <EmptyMedia variant="icon">{icon}</EmptyMedia>
        <EmptyTitle className="text-base">{title}</EmptyTitle>
        <EmptyDescription>{body}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
