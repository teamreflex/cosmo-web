import type { WebTx } from "@/lib/server/db";
import { lockForBan } from "@/lib/server/staff-users.server";
import { closeOpenOffers, tradeParty } from "@/lib/server/trades.server";
import type { BanUserInput } from "@/lib/universal/schema/staff-users";
import { liftedMarketBan, marketBanValues } from "@apollo/auth/market-ban";
import { tradeOffers, user } from "@apollo/database/web/schema";
import { and, asc, eq, isNotNull } from "drizzle-orm";

/**
 * Bans a user from the market and, in the same transaction, removes their open listings and closes
 * their pending offers.
 * Their accepted and disputed trades carry on: every write that starts a trade reads the ban under
 * the user's lock, so one that commits first is a trade they already have, and a later one is
 * refused.
 * Returns the ids of the offers it ended.
 */
export async function banFromMarket(tx: WebTx, { userId, expiresIn }: BanUserInput) {
  const { users } = await lockForBan(tx, userId);
  /**
   * Nothing here changes the accepted trades, but a task ending several of them locks their listings
   * one by one in the trades' order.
   * Locking the trades first keeps it and the ban from each holding a listing the other waits for
   * (docs/locking.md).
   */
  await tx
    .select({ id: tradeOffers.id })
    .from(tradeOffers)
    .where(
      and(eq(tradeOffers.kind, "trade"), eq(tradeOffers.status, "accepted"), tradeParty(userId)),
    )
    .orderBy(asc(tradeOffers.id))
    .for("no key update");
  await tx
    .update(user)
    .set({ ...marketBanValues(expiresIn), updatedAt: new Date() })
    .where(eq(user.id, userId));
  return closeOpenOffers(tx, userId, { by: "staff", notify: users });
}

/**
 * Lifts a user's market ban. Returns whether there was one, lapsed or not.
 */
export async function liftMarketBan(tx: WebTx, userId: string) {
  const lifted = await tx
    .update(user)
    .set({ ...liftedMarketBan, updatedAt: new Date() })
    .where(and(eq(user.id, userId), isNotNull(user.marketBannedAt)))
    .returning({ id: user.id });
  return lifted.length > 0;
}
