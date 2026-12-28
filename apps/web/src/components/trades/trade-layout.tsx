import { m } from "@/i18n/messages";
import { partyRole } from "@/lib/client/trades";
import { env } from "@/lib/env/client";
import type { TradeParty, TradeView as Trade } from "@/lib/universal/trades";
import { cn } from "@/lib/utils";
import type { TradeSide } from "@apollo/database/web/types";
import { otherSide } from "@apollo/trades/lifecycle";
import { type ComponentProps, type ReactNode, Suspense, use, useState } from "react";
import { browser } from "react-dom";
import FeedbackBadge from "../feedback/feedback-badge";
import type { FeedbackWindow } from "../feedback/feedback-leave-dialog";
import TradeFeedback from "../feedback/trade-feedback";
import ListingBottomBar from "../trade-listings/listing-bottom-bar";
import { Badge } from "../ui/badge";
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "../ui/item";
import { Skeleton } from "../ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs";
import { LazyChatPanel } from "./chat/lazy-chat-panel";
import TradeHeader, { PartyAvatar, PartyLink } from "./trade-header";
import TradeStatePanel from "./trade-state-panel";
import TradeSteps from "./trade-steps";
import TradeTimeline from "./trade-timeline";
import TransferRows from "./transfer-rows";

const chatHeight = "h-[min(40rem,calc(100dvh-12rem))] min-h-96";

// below laptop width the page splits into transfers and the chat
const tradeTabs = ["transfers", "chat"] as const;
type TradeTab = (typeof tradeTabs)[number];

/**
 * The page around the viewer's own parts: staff's banner above the steps,
 * the party's strip under the transfers, and the phone bar with the room
 * it takes at the bottom of the page. Once an offer is accepted, the chat
 * sits beside the transfers, or in its own tab below laptop width; before
 * that, the parties read the timeline there. Staff read the timeline under
 * the transfers instead, so it doesn't push the chat down.
 */
export default function TradeLayout({
  trade,
  side,
  chatReportId,
  onLeave,
  banner,
  notice,
  strip,
  bar,
}: {
  trade: Trade;
  /** the viewer's side, or null for staff */
  side: TradeSide | null;
  /** staff only: the open report they write to the chat under */
  chatReportId?: string;
  /** opens the party's leave-feedback dialog */
  onLeave?: (feedbackWindow: FeedbackWindow) => void;
  banner?: ReactNode;
  /** a party's notice above the trade's state, such as a request to cancel */
  notice?: ReactNode;
  strip?: ReactNode;
  bar?: { rows: 1 | 2; children: ReactNode };
}) {
  const [tab, setTab] = useState<TradeTab>("transfers");
  // messages from the other party or staff while the chat tab was closed
  const [unread, setUnread] = useState(0);
  // chat runs where the web app knows its URL, and opens once an offer is accepted
  const chat = env.VITE_CHAT_URL !== undefined && trade.stage === "trade";
  const chatTab = chat && tab === "chat";
  const chatClass = cn(chatHeight, !chatTab && "max-lg:hidden");
  const staffChat = chat && side === null;

  return (
    <>
      <TradeHeader trade={trade} side={side} />
      <div
        className={cn(
          "container flex flex-col gap-5 pt-5 lg:pt-6",
          bar === undefined ? "pb-10" : bar.rows === 1 ? "pb-28 md:pb-10" : "pb-40 md:pb-10",
        )}
      >
        {banner}
        <TradeSteps trade={trade} side={side} />
        {chat && (
          <Tabs
            className="lg:hidden"
            value={tab}
            onValueChange={(value) => {
              const picked = tradeTabs.find((option) => option === value);
              if (picked !== undefined) {
                setTab(picked);
                if (picked === "chat") setUnread(0);
              }
            }}
          >
            <TabsList aria-label={m.trade_page_tabs_label()} className="w-full max-md:h-10">
              <TabsTrigger value="transfers" className="flex-1">
                {m.trade_page_tab_transfers()}
              </TabsTrigger>
              <TabsTrigger value="chat" className="flex-1">
                {m.trade_page_tab_chat()}
                {unread > 0 && (
                  <Badge className="h-4.5 min-w-4.5 px-1 font-mono tabular-nums">{unread}</Badge>
                )}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start">
          <div className={cn("flex min-w-0 flex-col gap-4", chatTab && "max-lg:hidden")}>
            {notice}
            <TradeStatePanel trade={trade} side={side} onLeave={onLeave} />
            <TransferRows trade={trade} side={side}>
              {strip}
            </TransferRows>
            {trade.state.status === "accepted" && (
              <p className="text-xs leading-relaxed text-muted-foreground">
                {trade.payment === null
                  ? m.trade_page_deadline_note()
                  : m.trade_page_deadline_note_payment()}
              </p>
            )}
            {staffChat && (
              <>
                <TradeTimeline trade={trade} side={side} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <PartyCards trade={trade} side={side} />
                </div>
              </>
            )}
          </div>
          <aside
            className={cn(
              "flex min-w-0 flex-col gap-4",
              // the chat stays in reach down a long trade, below the page's sticky headers
              staffChat && "lg:sticky lg:top-34",
            )}
          >
            {!staffChat && (
              <div className={cn("flex min-w-0 flex-col gap-4", chatTab && "max-lg:hidden")}>
                <PartyCards trade={trade} side={side} />
                {side !== null && <TradeFeedback trade={trade} side={side} />}
                {/* the parties read every event in the chat */}
                {!chat && <TradeTimeline trade={trade} side={side} />}
              </div>
            )}
            {chat && (
              <Suspense fallback={<Skeleton className={chatClass} />}>
                <BrowserChatPanel
                  trade={trade}
                  side={side}
                  reportId={chatReportId}
                  className={chatClass}
                  onIncoming={() => {
                    if (!chatTab) setUnread((total) => total + 1);
                  }}
                />
              </Suspense>
            )}
          </aside>
        </div>
      </div>
      {bar !== undefined && <ListingBottomBar>{bar.children}</ListingBottomBar>}
    </>
  );
}

/**
 * The server never renders the panel, whose client would dial chat, so it
 * bails out before the lazy chunk loads.
 */
function BrowserChatPanel(props: ComponentProps<typeof LazyChatPanel>) {
  use(browser("The chat panel connects to chat from the browser."));
  return <LazyChatPanel {...props} />;
}

// who the viewer trades with, or both parties for staff
function PartyCards({ trade, side }: { trade: Trade; side: TradeSide | null }) {
  return ((side === null ? ["from", "to"] : [otherSide(side)]) satisfies TradeSide[]).map(
    (party) => (
      <PartyCard key={party} party={trade.parties[party]} role={partyRole(party, trade)} />
    ),
  );
}

/**
 * A party to the trade: their avatar and name, linking to their profile
 * when they have a COSMO username, whether they posted or accepted the
 * listing, or sent or received the offer, and their rating, which a deleted
 * party has none of.
 */
function PartyCard({ party, role }: { party: TradeParty; role: string }) {
  return (
    <Item variant="outline" className="bg-card">
      <ItemMedia>
        <PartyAvatar party={party} className="size-9 text-sm" />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="max-w-full">
          <PartyLink party={party} />
        </ItemTitle>
        <ItemDescription>{role}</ItemDescription>
        {party.user !== null && <FeedbackBadge variant="full" rep={party.rep} />}
      </ItemContent>
    </Item>
  );
}
