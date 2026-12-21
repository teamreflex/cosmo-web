import {
  type ListMatchNotificationType,
  listMatchNotificationTypes,
  type NotificationType,
  type OfferCloser,
  type TradeNotificationType,
  tradeNotificationTypes,
  type TradeOfferStatus,
} from "@apollo/database/web/types";
import type { TradePart } from "@apollo/trades/lifecycle";
import type { TradePayment } from "@apollo/trades/payment";
import type { CounterParent } from "./trades";

export function isListMatchNotification(
  type: NotificationType,
): type is ListMatchNotificationType {
  return listMatchNotificationTypes.some((listMatch) => listMatch === type);
}

// false for the enum's retired values, which nothing writes any more
export function isTradeNotification(
  type: NotificationType,
): type is TradeNotificationType {
  return tradeNotificationTypes.some((trade) => trade === type);
}

export type NotificationCollection = {
  slug: string;
  name: string;
  frontImage: string;
  frontImageVersion: string | null;
};

// `username` is null when the user has no COSMO link, `avatar` when they have no picture
type NotificationUser = {
  userId: string;
  username: string | null;
  avatar: string | null;
};

/**
 * A token a trade notification names. `serial` and `collection` are null
 * when the indexer no longer has it.
 */
export type NotificationToken = {
  tokenId: number;
  serial: number | null;
  collection: NotificationCollection | null;
};

/**
 * Who caused a trade notification: the recipient's other party, or a staff
 * member who wrote in the trade's chat, named by their COSMO username or
 * else their Apollo username (null when they have neither).
 */
export type TradeActor =
  | ({ kind: "party" } & NotificationUser)
  | { kind: "staff"; name: string | null };

/**
 * What a trade notification shows. `actor` is who caused it, or null when
 * staff acted unnamed or the system did. `counterparty` is the recipient's other
 * party, null on a listing or once their account is gone. `offer` is the
 * trade, or the listing for listing_closed. `objekts` is what the poster of
 * a listing_claimed or the proposer of an offer_received sends, and `asked`
 * how many objekts that offer asks for in return. `payment` is the trade's
 * payment on a listing_claimed, offer_received, offer_accepted or
 * offer_stale, whose items are read, and `yourPart` what the recipient
 * does in the trade (TradePart) on a listing_claimed, where they are its
 * poster, or an offer_accepted, where they proposed it. `tokenYours` says the
 * objekt `token` on offer_stale is the recipient's own. `onListing` says an
 * offer notification's trade is on a listing. `counters` is what the trade
 * answers as a counter, a first offer or another counter, and null for a
 * first offer. `closer` is what closed a declined offer when a party didn't:
 * a ban, or the listing closing.
 */
type TradeNotificationFields = {
  kind: "trade";
  type: TradeNotificationType;
  unread: boolean;
  actor: TradeActor | null;
  counterparty: NotificationUser | null;
  offer: { id: string; status: TradeOfferStatus };
  token: NotificationToken | null;
  tokenYours: boolean;
  onListing: boolean;
  counters: CounterParent["kind"] | null;
  closer: OfferCloser | null;
  objekts: NotificationToken[];
  asked: number;
  payment: TradePayment | null;
  yourPart: TradePart | null;
};

/**
 * Which wording a notification about the recipient's offer takes: a counter's whenever the trade
 * answered another offer, on a listing or not, else an offer on a listing's or a direct offer's.
 */
export function offerWording({
  onListing,
  counters,
}: Pick<TradeNotificationFields, "onListing" | "counters">) {
  if (counters !== null) return "counter";
  return onListing ? "listing" : "direct";
}

/**
 * One notification as the bell's pages return it, newest first. A list
 * match's `collection` is null when the indexer no longer has it.
 */
export type NotificationRow =
  | {
      kind: "list_match";
      id: string;
      createdAt: Date;
      type: ListMatchNotificationType;
      unread: boolean;
      actor: NotificationUser;
      list: { id: string; slug: string };
      collection: NotificationCollection | null;
    }
  | (TradeNotificationFields & { id: string; createdAt: Date });

export type NotificationPage = {
  rows: NotificationRow[];
  nextCursor: string | undefined;
};

/**
 * A row in the bell: a burst of one actor's adds to one of their lists, or a
 * single trade notification. `ids` are every loaded notification in it, for
 * marking read.
 */
export type NotificationListItem =
  | {
      kind: "list_match";
      type: ListMatchNotificationType;
      ids: string[];
      lastAt: Date;
      unread: boolean;
      itemCount: number;
      actor: NotificationUser;
      list: { id: string; slug: string };
      // the newest few, for the row's names and thumbnails
      collections: NotificationCollection[];
    }
  | (TradeNotificationFields & { ids: string[]; lastAt: Date });

type ListMatchBurst = Extract<NotificationListItem, { kind: "list_match" }>;

/**
 * A burst is a run of one user's list-match notifications sharing type,
 * actor, list and read state, with no gap longer than this between
 * neighbours.
 */
const BURST_GAP_MS = 6 * 60 * 60 * 1000;
const BURST_COLLECTIONS = 5;

/**
 * Group rows, newest first, into bursts ordered by their newest row. Trade
 * notifications each stand alone.
 */
export function groupNotifications(rows: NotificationRow[]) {
  const items: NotificationListItem[] = [];
  // the open burst per partition, and the time of its oldest row so far
  const open = new Map<string, { burst: ListMatchBurst; oldest: Date }>();

  for (const row of rows) {
    if (row.kind === "trade") {
      const { id, createdAt, ...fields } = row;
      items.push({ ...fields, ids: [id], lastAt: createdAt });
      continue;
    }

    const key = `${row.type}|${row.actor.userId}|${row.list.id}|${row.unread}`;
    const current = open.get(key);

    if (
      current !== undefined &&
      current.oldest.getTime() - row.createdAt.getTime() <= BURST_GAP_MS
    ) {
      current.burst.ids.push(row.id);
      current.burst.itemCount++;
      if (
        row.collection !== null &&
        current.burst.collections.length < BURST_COLLECTIONS
      ) {
        current.burst.collections.push(row.collection);
      }
      current.oldest = row.createdAt;
      continue;
    }

    const burst: ListMatchBurst = {
      kind: "list_match",
      type: row.type,
      ids: [row.id],
      lastAt: row.createdAt,
      unread: row.unread,
      itemCount: 1,
      actor: row.actor,
      list: row.list,
      collections: row.collection === null ? [] : [row.collection],
    };
    items.push(burst);
    open.set(key, { burst, oldest: row.createdAt });
  }

  return items;
}
