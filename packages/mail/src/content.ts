import type { TradePart } from "@apollo/trades/lifecycle";
import type { ReactElement } from "react";

/**
 * An objekt drawn as a card: its front image, or in clients that can't show
 * the WebP image, a card in its collection's colours with its number.
 */
export type MailObjekt = {
  member: string;
  // printed on the fallback card, e.g. "201Z"
  collectionNo: string;
  serial: number;
  imageUrl: string;
  backgroundColor: string;
  textColor: string;
};

// a numeric amount as Postgres returns it, e.g. "20.00", and its ISO 4217 code
export type MailPayment = { amount: string; currency: string };

// what one party of a trade does, and what it sends
export type MailTradeSide = {
  part: TradePart;
  objekts: MailObjekt[];
  payments: MailPayment[];
};

type NotificationItemRef = {
  // the notification's row id
  id: string;
  // the trade or offer page
  url: string;
};

// a notification that names its trade's other party and shows what the trade swaps
export type TradeItem = NotificationItemRef & {
  // the recipient's counterparty's COSMO username, null once their account or link is gone
  party: string | null;
  youGet: MailTradeSide;
  youSend: MailTradeSide;
} & (
    | ({ type: "offer_received" } & Expiring)
    // `again` when the counter answers the recipient's own counter
    | ({ type: "offer_countered"; again: boolean } & Expiring)
    // `counter` when the accepted offer was the recipient's counter
    | ({ type: "offer_accepted"; counter: boolean } & Deadlined)
    | ({ type: "listing_claimed" } & Deadlined)
    | ({ type: "trade_deadline_extended" } & Deadlined)
    | ({ type: "trade_cancel_requested" } & Deadlined)
    | { type: "trade_cancel_agreed" }
    | { type: "trade_cancelled"; byStaff: boolean }
    | { type: "trade_disputed"; byStaff: boolean }
    | { type: "trade_dispute_resolved"; outcome: "completed" | "cancelled" }
    // a moderator's reminder that the trade is waiting on the recipient
    | ({ type: "trade_reminder" } & Deadlined)
  );

/**
 * A moderator's reminder as an address that was never verified gets it.
 * It names no party and shows nothing of the trade, because the address may not be its user's.
 */
type BareReminderItem = NotificationItemRef & {
  type: "trade_reminder_bare";
};

/**
 * One notification in a notification email, carrying data rather than copy:
 * each type's wording lives in its component and `notificationSubject()`.
 */
export type NotificationItem = TradeItem | BareReminderItem;

// when a pending offer expires unanswered
type Expiring = { expiresAt: Date | null };
// when a live trade's send deadline passes
type Deadlined = { deadlineAt: Date | null };

// `body` is the filled-in template, rendered by `send()`
export type Mail = { to: string; subject: string; body: ReactElement };
