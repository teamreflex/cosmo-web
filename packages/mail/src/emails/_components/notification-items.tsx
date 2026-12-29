import type { TradePart } from "@apollo/trades/lifecycle";
import { accountName } from "@apollo/util";
import { Section, Text } from "react-email";
import type { NotificationItem, TradeItem } from "../../content";
import { ActionButton } from "./layout";
import type { RenderConfig } from "./layout";
import { TradeSummary } from "./objekts";

const dateFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/**
 * Users' timezones aren't stored, so times are shown in UTC and named so.
 */
function formatTime(date: Date) {
  return `${dateFormat.format(date)} UTC`;
}

// named as the bell names them
export function partyName(item: TradeItem) {
  return item.party === null ? "Deleted user" : accountName(item.party);
}

/**
 * What a notification says, without its full stop. It is also the inbox
 * preview line when it leads its email, and the subject for most types.
 */
export function itemLine(item: NotificationItem, appName: string): string {
  if (item.type === "trade_reminder_bare") {
    return "A moderator sent you a reminder: one of your trades is waiting on you";
  }
  const party = partyName(item);
  switch (item.type) {
    case "trade_reminder":
      return `A moderator sent you a reminder: your trade with ${party} is waiting on you`;
    case "offer_received":
      return `${party} sent you an offer`;
    case "offer_countered":
      return item.again ? `${party} sent you a new counter` : `${party} countered your offer`;
    case "offer_accepted":
      return item.counter ? `${party} accepted your counter` : `${party} accepted your offer`;
    case "listing_claimed":
      return `${party} accepted your listing`;
    case "trade_deadline_extended":
      return `A moderator gave your trade with ${party} more time`;
    case "trade_cancel_requested":
      return `${party} asked to cancel your trade`;
    case "trade_cancel_agreed":
      return `${party} agreed to cancel your trade`;
    case "trade_cancelled":
      return item.byStaff
        ? `${appName} staff cancelled your trade with ${party}`
        : `${party} cancelled your trade`;
    case "trade_disputed":
      return item.byStaff
        ? `${appName} staff paused your trade with ${party} for review`
        : `${party} opened a dispute on your trade`;
    case "trade_dispute_resolved":
      return `A moderator resolved the dispute on your trade with ${party}: ${item.outcome}`;
  }
}

// the muted line under it: what the recipient must do, and by when
function itemDetail(item: NotificationItem): string | null {
  switch (item.type) {
    case "offer_received":
    case "offer_countered":
      return item.expiresAt === null
        ? null
        : `It expires unanswered at ${formatTime(item.expiresAt)}.`;
    case "offer_accepted":
    case "listing_claimed":
    case "trade_deadline_extended":
      return item.deadlineAt === null
        ? null
        : sendYourSide[item.youSend.part](formatTime(item.deadlineAt));
    case "trade_cancel_requested":
      return item.deadlineAt === null
        ? "Open the trade to agree or keep it."
        : `It carries on until you answer, and its deadline is ${formatTime(item.deadlineAt)}. Open the trade to agree or keep it.`;
    case "trade_disputed":
      return "The trade is frozen until a moderator settles it.";
    case "trade_reminder":
      return item.deadlineAt === null
        ? "Open the trade to see what's left on your side."
        : `Open the trade to see what's left on your side. Its deadline is ${formatTime(item.deadlineAt)}.`;
    case "trade_reminder_bare":
      return "Sign in and open the trade to see what's left on your side.";
    case "trade_cancel_agreed":
    case "trade_cancelled":
    case "trade_dispute_resolved":
      return null;
  }
}

// what the recipient does before the deadline: send, pay outside Apollo and mark it paid, or both
const sendYourSide = {
  send: (deadline) => `Send your side by ${deadline}.`,
  pay: (deadline) => `Pay by ${deadline}, then press “Mark paid” on the trade page.`,
  send_pay: (deadline) =>
    `Send your side and pay by ${deadline}, then press “Mark paid” on the trade page.`,
} satisfies Record<TradePart, (deadline: string) => string>;

/**
 * One notification: its line, what to do by when, both sides of its trade unless it is a bare
 * reminder, and a button to its offer, counter or trade.
 */
export function NotificationItemView({
  item,
  config,
}: {
  item: NotificationItem;
  config: RenderConfig;
}) {
  const detail = itemDetail(item);
  return (
    <>
      <Text className="m-0 text-[15px] leading-[24px]">{itemLine(item, config.appName)}.</Text>
      {detail === null ? null : (
        <Text className="m-0 mt-1 text-[14px] leading-[22px] text-muted">{detail}</Text>
      )}
      {item.type === "trade_reminder_bare" ? null : (
        <TradeSummary youGet={item.youGet} youSend={item.youSend} />
      )}
      <Section className="pt-5">
        <ActionButton
          label={
            item.type === "offer_received"
              ? "View offer"
              : item.type === "offer_countered"
                ? "View counter"
                : "View trade"
          }
          url={item.url}
        />
      </Section>
    </>
  );
}
