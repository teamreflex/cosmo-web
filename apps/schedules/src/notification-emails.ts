import { hasMailableEmail, isBanActive } from "@apollo/auth/guard";
import type { collections } from "@apollo/database/indexer/schema";
import type { user } from "@apollo/database/web/schema";
import type {
  Notification,
  TradeOffer,
  TradeOfferItem,
  TradeSide,
} from "@apollo/database/web/types";
import { objektFrontImageUrl } from "@apollo/image";
import type { MailObjekt, MailTradeSide, NotificationItem } from "@apollo/mail";
import { otherSide, tradeParts } from "@apollo/trades/lifecycle";
import {
  type EmailNotificationType,
  isEmailNotificationType,
  isOptedOut,
} from "@apollo/trades/notifications";

// a row older than this is stale news by the time it could be mailed
const MAX_AGE = 24 * 60 * 60 * 1000;

/**
 * A notification as the claim returns it.
 */
type ClaimedNotification = Pick<
  Notification,
  "id" | "userId" | "type" | "createdAt" | "readAt" | "actorId" | "offerId"
>;

// a claimed row of a mailed type, fresh enough to mail, and unread unless a moderator sent it
type MailableNotification = ClaimedNotification & {
  type: EmailNotificationType;
};

/**
 * Whether a claimed row could be mailed before its recipient and trade are read, so the run reads
 * them only for these rows.
 * A moderator's reminder is mailed read or unread, because the email is what they asked for.
 */
export function isEmailable(
  row: ClaimedNotification,
  now: Date,
): row is MailableNotification {
  return (
    isEmailNotificationType(row.type) &&
    (row.readAt === null || row.type === "trade_reminder") &&
    now.getTime() - row.createdAt.getTime() <= MAX_AGE
  );
}

type Recipient = Pick<
  typeof user.$inferSelect,
  | "id"
  | "email"
  | "emailVerified"
  | "banned"
  | "banExpires"
  | "emailNotifications"
>;

/**
 * The trade or offer a row is about, with each party's COSMO username (null
 * once their account or link is gone), and whether the offer a counter
 * answers (`parentId`) is itself a counter (false without a parent).
 */
type NotifiedOffer = Pick<
  TradeOffer,
  | "id"
  | "status"
  | "fromUserId"
  | "toUserId"
  | "deadlineAt"
  | "expiresAt"
  | "cancelRequestedBy"
  | "parentId"
> & { fromName: string | null; toName: string | null; parentCounter: boolean };

// what a trade or offer's party sends: an objekt by token, or a payment
type NotifiedItem = Pick<
  TradeOfferItem,
  "offerId" | "sender" | "kind" | "tokenId" | "amount" | "currency"
>;

// an objekt from the indexer, for its card
type NotifiedObjekt = {
  serial: number;
  collection: Pick<
    typeof collections.$inferSelect,
    | "slug"
    | "member"
    | "collectionNo"
    | "frontImage"
    | "frontImageVersion"
    | "backgroundColor"
    | "textColor"
  >;
};

type PlanInput = {
  rows: MailableNotification[];
  recipients: Map<string, Recipient>;
  offers: Map<string, NotifiedOffer>;
  // each offer's items in the order they were added
  items: Map<string, NotifiedItem[]>;
  // by token id
  objekts: Map<number, NotifiedObjekt>;
  now: Date;
  appUrl: (path: string) => string;
  // the CDN mirroring objekt images, for their URLs
  cdnUrl: string;
};

/**
 * One email for one user. `rowIds` are the rows it covers, released for the
 * next run when SES refuses it.
 */
type PlannedEmail = {
  userId: string;
  rowIds: string[];
  to: string;
  // most urgent first
  items: [NotificationItem, ...NotificationItem[]];
};

/**
 * Lower is more urgent.
 * The subject comes from the most urgent row, and the body lists rows in this order: a moderator's
 * reminder, then a started send deadline.
 */
const URGENCY = {
  trade_reminder: 0,
  offer_accepted: 1,
  listing_claimed: 2,
  trade_disputed: 3,
  trade_cancel_requested: 4,
  trade_cancelled: 5,
  trade_cancel_agreed: 6,
  trade_dispute_resolved: 7,
  trade_deadline_extended: 8,
  offer_received: 9,
  offer_countered: 10,
} as const satisfies Record<EmailNotificationType, number>;

type EmailedRow = MailableNotification & {
  offer: NotifiedOffer;
  recipient: Recipient;
};

/**
 * Both sides of a row's trade from the recipient's view. An objekt the
 * indexer doesn't know is left out, since there's nothing to draw.
 */
function tradeSides(row: EmailedRow, mine: TradeSide, input: PlanInput) {
  const items = input.items.get(row.offer.id) ?? [];
  const parts = tradeParts(items);
  const side = (sender: NotifiedItem["sender"]): MailTradeSide => ({
    part: parts[sender],
    objekts: items.flatMap((item): MailObjekt[] => {
      const objekt =
        item.sender === sender && item.tokenId !== null
          ? input.objekts.get(item.tokenId)
          : undefined;
      if (objekt === undefined) return [];
      const { collection } = objekt;
      return [
        {
          member: collection.member,
          collectionNo: collection.collectionNo,
          serial: objekt.serial,
          imageUrl: objektFrontImageUrl(input.cdnUrl, collection, "xs"),
          backgroundColor: collection.backgroundColor,
          textColor: collection.textColor,
        },
      ];
    }),
    payments: items.flatMap((item) =>
      item.sender === sender && item.amount !== null && item.currency !== null
        ? [{ amount: item.amount, currency: item.currency }]
        : [],
    ),
  });
  return { youGet: side(otherSide(mine)), youSend: side(mine) };
}

// which party of the row's trade its recipient is
function recipientSide(row: MailableNotification, offer: NotifiedOffer) {
  return offer.fromUserId === row.userId ? "from" : "to";
}

// the row as its email item: who, what each side sends, and its type's facts
function toItem(row: EmailedRow, input: PlanInput): NotificationItem {
  const { offer } = row;
  const url = input.appUrl(`/trade/${offer.id}`);
  // an address that was never verified may not be its user's, so it learns nothing of the trade
  if (row.type === "trade_reminder" && !row.recipient.emailVerified) {
    return { type: "trade_reminder_bare", id: row.id, url };
  }
  const mine = recipientSide(row, offer);
  const base = {
    id: row.id,
    party: mine === "from" ? offer.toName : offer.fromName,
    url,
    ...tradeSides(row, mine, input),
  };
  switch (row.type) {
    case "offer_received":
      return { ...base, type: row.type, expiresAt: row.offer.expiresAt };
    // the row names the counter, so it counters a counter when its parent was one
    case "offer_countered":
      return {
        ...base,
        type: row.type,
        expiresAt: row.offer.expiresAt,
        again: offer.parentCounter,
      };
    case "offer_accepted":
      return {
        ...base,
        type: row.type,
        deadlineAt: row.offer.deadlineAt,
        counter: offer.parentId !== null,
      };
    case "listing_claimed":
    case "trade_deadline_extended":
      return { ...base, type: row.type, deadlineAt: row.offer.deadlineAt };
    // a disputed trade's deadline has stopped, so the email names none
    case "trade_cancel_requested":
    case "trade_reminder":
      return {
        ...base,
        type: row.type,
        deadlineAt: offer.status === "accepted" ? offer.deadlineAt : null,
      };
    case "trade_cancel_agreed":
      return { ...base, type: row.type };
    case "trade_cancelled":
    case "trade_disputed":
      // a null actor means staff acted, as the bell reads it
      return { ...base, type: row.type, byStaff: row.actorId === null };
    case "trade_dispute_resolved":
      return {
        ...base,
        type: row.type,
        outcome: row.offer.status === "cancelled" ? "cancelled" : "completed",
      };
  }
}

/**
 * Whether a row still needs mailing once its trade is read.
 * A request to cancel does only while the trade is live and the other side's request stands, since
 * the asker may have withdrawn it, or the trade ended, before the row was claimed.
 * A moderator's reminder does only while the trade is live, since nothing is left to do on one
 * that ended.
 */
function isCurrent(row: MailableNotification, offer: NotifiedOffer) {
  const live = offer.status === "accepted" || offer.status === "disputed";
  switch (row.type) {
    case "trade_cancel_requested":
      return (
        live && offer.cancelRequestedBy === otherSide(recipientSide(row, offer))
      );
    case "trade_reminder":
      return live;
    default:
      return true;
  }
}

/**
 * Groups mailable rows into one email per user, dropping those whose trade is gone or no longer
 * needs them, or whose recipient can't be mailed.
 * A moderator's reminder skips the recipient's opt-outs and goes to an unverified address too, as
 * long as it is an address SES can take.
 */
export function planEmails(input: PlanInput) {
  const { recipients, offers, now } = input;

  const emailed = input.rows.flatMap((row): EmailedRow[] => {
    const offer = row.offerId === null ? undefined : offers.get(row.offerId);
    const recipient = recipients.get(row.userId);
    if (offer === undefined || recipient === undefined) return [];
    if (!isCurrent(row, offer)) return [];
    if (isBanActive(recipient, now)) return [];
    if (row.type === "trade_reminder") {
      if (!hasMailableEmail(recipient)) return [];
    } else {
      if (!recipient.emailVerified) return [];
      if (isOptedOut(recipient.emailNotifications, row.type)) return [];
    }
    return [{ ...row, offer, recipient }];
  });

  return [...Map.groupBy(emailed, (row) => row.userId)].flatMap(
    ([userId, rows]): PlannedEmail[] => {
      // most urgent first, newest first within a type
      const sorted = rows.toSorted(
        (a, b) =>
          URGENCY[a.type] - URGENCY[b.type] ||
          b.createdAt.getTime() - a.createdAt.getTime(),
      );
      const [first, ...rest] = sorted;
      if (first === undefined) return [];
      return [
        {
          userId,
          rowIds: sorted.map((row) => row.id),
          to: first.recipient.email,
          items: [
            toItem(first, input),
            ...rest.map((row) => toItem(row, input)),
          ],
        },
      ];
    },
  );
}
