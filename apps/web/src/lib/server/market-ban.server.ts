import type { WebTx } from "@/lib/server/db";
import { lockForBan } from "@/lib/server/staff-users.server";
import { closeOpenOffers } from "@/lib/server/trades.server";
import type { BanUserInput } from "@/lib/universal/schema/staff-users";
import { liftedMarketBan, marketBanValues } from "@apollo/auth/market-ban";
import { user } from "@apollo/database/web/schema";
import { and, eq, isNotNull } from "drizzle-orm";

/**
 * Bans a user from the market and, in the same transaction, removes their open listings and closes
 * their pending offers.
 * Their accepted and disputed trades carry on: every write that starts a trade reads the ban under
 * the user's lock, so one that commits first is a trade they already have, and a later one is
 * refused.
 * Returns the ids of the offers it ended.
 */
export async function banFromMarket(tx: WebTx, { userId, reason, expiresIn }: BanUserInput) {
  const { users } = await lockForBan(tx, userId);
  await tx
    .update(user)
    .set({ ...marketBanValues({ reason, expiresIn }), updatedAt: new Date() })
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
