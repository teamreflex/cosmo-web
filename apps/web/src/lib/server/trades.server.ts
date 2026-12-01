import type {
  LiveTradesBlocker,
  LiveTradeSummary,
} from "@/lib/universal/account-deletion";
import { isBanActive } from "@apollo/auth/guard";
import {
  notifications,
  tradeMessages,
  tradeOffers,
} from "@apollo/database/web/schema";
import { bumpUpdatedAt } from "@apollo/database/web/sql";
import {
  liveTradeStatuses,
  type NewNotification,
  type TradeSide,
} from "@apollo/database/web/types";
import {
  listingTransition,
  offerTransition,
  otherSide,
  proposerId,
} from "@apollo/trades/lifecycle";
import { and, asc, EmptyFilter, eq, or, sql } from "drizzle-orm";
import type { DbOrTx, WebTx } from "./db";
import type { LockedUser } from "./trades/trade.server";

/**
 * The trade or offer has the user as either party.
 */
export function tradeParty(userId: string) {
  return or(
    eq(tradeOffers.fromUserId, userId),
    eq(tradeOffers.toUserId, userId),
  );
}

/**
 * The trade or offer has the user on a side pinned to the address.
 */
export function addressParty(userId: string, address: string) {
  return or(
    and(
      eq(tradeOffers.fromUserId, userId),
      eq(tradeOffers.fromAddress, address),
    ),
    and(eq(tradeOffers.toUserId, userId), eq(tradeOffers.toAddress, address)),
  );
}

/**
 * The trade started as an offer the user proposed (`proposer`), or as one
 * their other party proposed to them (`answerer`). Claims match neither.
 */
export function offerParty(userId: string, role: "proposer" | "answerer") {
  const proposedBy = (side: TradeSide) =>
    role === "proposer" ? side : otherSide(side);
  return or(
    and(
      eq(tradeOffers.fromUserId, userId),
      eq(tradeOffers.proposedBy, proposedBy("from")),
    ),
    and(
      eq(tradeOffers.toUserId, userId),
      eq(tradeOffers.proposedBy, proposedBy("to")),
    ),
  );
}

/**
 * The user's accepted and disputed trades, or with an address only those
 * pinned to it on the user's side, which keep them from deleting their
 * account or unlinking the address until each one ends. Each names the other
 * party by the COSMO account behind their pinned address.
 */
export async function liveTradesBlocker(
  executor: DbOrTx,
  userId: string,
  address?: string,
): Promise<LiveTradesBlocker | null> {
  const trades = await executor.query.tradeOffers.findMany({
    where: {
      kind: "trade",
      status: { in: [...liveTradeStatuses] },
      OR: [
        { fromUserId: userId, fromAddress: address ?? EmptyFilter },
        { toUserId: userId, toAddress: address ?? EmptyFilter },
      ],
    },
    columns: {
      id: true,
      status: true,
      fromUserId: true,
      fromAddress: true,
      toAddress: true,
      deadlineAt: true,
    },
    with: {
      fromCosmo: { columns: { username: true } },
      toCosmo: { columns: { username: true } },
      items: { columns: { sender: true }, where: { kind: "payment" } },
    },
    orderBy: { deadlineAt: "asc" },
  });

  const [first, ...rest] = trades.map((trade): LiveTradeSummary => {
    const side = trade.fromUserId === userId ? "from" : "to";
    const other =
      side === "from"
        ? { cosmo: trade.toCosmo, address: trade.toAddress }
        : { cosmo: trade.fromCosmo, address: trade.fromAddress };
    const [payment] = trade.items;

    return {
      id: trade.id,
      kind:
        payment === undefined
          ? "trade"
          : payment.sender === side
            ? "purchase"
            : "sale",
      // the trade checks guarantee both addresses
      counterparty: other.cosmo?.username ?? other.address ?? "",
      state:
        trade.status === "disputed" || trade.deadlineAt === null
          ? { kind: "disputed" }
          : { kind: "deadline", at: trade.deadlineAt },
    };
  });

  return first === undefined
    ? null
    : { kind: "live-trades", trades: [first, ...rest] };
}

/**
 * What closes a user's open listings and pending offers: their account's
 * deletion, a ban, or the user unlinking one address, which closes only the
 * offers pinned to it, as their own withdrawal or decline.
 */
type OfferCloser =
  | { by: "deletion" }
  | { by: "staff"; notify: readonly LockedUser[] }
  | { by: "unlink"; address: string; notify: readonly LockedUser[] };

/**
 * Close the user's open listings, withdraw the pending offers they proposed
 * and decline the ones proposed to them, putting each offer's ending on its
 * timeline. A deletion or a ban is named as what closed them rather than a
 * party; an unlink names the user's own side. Deleting the account withdraws
 * the listings and a ban removes them; an unlink leaves them, because open
 * listings at its address refuse it. A ban and an unlink tell the proposer of
 * each declined offer, whose row the caller holds locked in `notify`. The
 * pending offers, then the listings, are locked in id order first
 * (docs/locking.md), as the outbox drain locks them to turn offers stale and
 * break listings, since a multi-row update locks in scan order. Accepted and
 * disputed trades are left alone: they block deletion and unlinking, and a
 * ban disputes them first. Returns the ids of the offers it ended.
 */
export async function closeOpenOffers(
  tx: WebTx,
  userId: string,
  closer: OfferCloser,
) {
  const listing = listingTransition(
    closer.by === "staff" ? "remove" : "withdraw",
  );
  const withdraw = offerTransition("withdraw");
  const decline = offerTransition("decline");
  const party =
    closer.by === "unlink"
      ? addressParty(userId, closer.address)
      : tradeParty(userId);
  // only open listings; their live trades carry on, which a deletion waits for and a ban disputes
  const openListings = and(
    eq(tradeOffers.fromUserId, userId),
    eq(tradeOffers.kind, "listing"),
    eq(tradeOffers.status, "open"),
  );
  // open listings at the address block an unlink, so it closes offers only
  const closesListings = closer.by !== "unlink";
  const sent = or(
    closesListings ? openListings : undefined,
    and(
      offerParty(userId, "proposer"),
      party,
      eq(tradeOffers.kind, "trade"),
      eq(tradeOffers.status, withdraw.from),
    ),
  );
  const received = and(
    offerParty(userId, "answerer"),
    party,
    eq(tradeOffers.kind, "trade"),
    eq(tradeOffers.status, decline.from),
  );
  await tx
    .select({ id: tradeOffers.id })
    .from(tradeOffers)
    .where(
      and(
        party,
        eq(tradeOffers.kind, "trade"),
        eq(tradeOffers.status, "pending"),
      ),
    )
    .orderBy(asc(tradeOffers.id))
    .for("no key update");
  if (closesListings) {
    await tx
      .select({ id: tradeOffers.id })
      .from(tradeOffers)
      .where(openListings)
      .orderBy(asc(tradeOffers.id))
      .for("no key update");
  }

  const withdrawn = await tx
    .update(tradeOffers)
    .set({
      status: sql`CASE WHEN ${tradeOffers.kind} = 'listing' THEN ${listing.to}::trade_offer_status ELSE ${withdraw.to}::trade_offer_status END`,
      endedAt: sql`now()`,
      updatedAt: bumpUpdatedAt,
    })
    .where(sent)
    .returning({
      id: tradeOffers.id,
      kind: tradeOffers.kind,
      fromUserId: tradeOffers.fromUserId,
    });
  const declined = await tx
    .update(tradeOffers)
    .set({ status: decline.to, endedAt: sql`now()`, updatedAt: bumpUpdatedAt })
    .where(received)
    .returning({
      id: tradeOffers.id,
      fromUserId: tradeOffers.fromUserId,
      toUserId: tradeOffers.toUserId,
      proposedBy: tradeOffers.proposedBy,
    });

  // the ban or the deletion, or the side the unlinking user is on
  const by = (offer: { fromUserId: string | null }) =>
    closer.by === "unlink"
      ? offer.fromUserId === userId
        ? "from"
        : "to"
      : closer.by;
  const ended = withdrawn.filter((offer) => offer.kind === "trade");
  const events = [
    ...ended.map((offer): typeof tradeMessages.$inferInsert => ({
      tradeId: offer.id,
      kind: "event",
      event: { type: "withdrawn", by: by(offer) },
    })),
    ...declined.map((offer): typeof tradeMessages.$inferInsert => ({
      tradeId: offer.id,
      kind: "event",
      event: { type: "declined", by: by(offer) },
    })),
  ];
  if (events.length > 0) await tx.insert(tradeMessages).values(events);

  /**
   * Declines by a ban or an unlink tell their proposers, skipping a banned
   * proposer. A ban's don't name who was banned.
   */
  const told =
    closer.by === "deletion"
      ? []
      : declined.flatMap((offer) =>
          closer.notify.flatMap((row): NewNotification[] =>
            row.id === proposerId(offer) && !isBanActive(row)
              ? [
                  {
                    type: "offer_declined",
                    userId: row.id,
                    offerId: offer.id,
                    actorId: closer.by === "unlink" ? userId : null,
                    tokenId: null,
                  },
                ]
              : [],
          ),
        );
  if (told.length > 0) await tx.insert(notifications).values(told);

  return [...ended, ...declined].map((offer) => offer.id);
}
