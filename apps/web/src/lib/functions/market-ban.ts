import { db } from "@/lib/server/db";
import { banFromMarket, liftMarketBan } from "@/lib/server/market-ban.server";
import { staffMiddleware } from "@/lib/server/middlewares";
import { recordBan } from "@/lib/server/reports.server";
import { recordStaffAudit } from "@/lib/server/staff-audit.server";
import { guardUserChange } from "@/lib/server/staff-users.server";
import { publishTradeUpdates } from "@/lib/server/trade-events.server";
import { banUserInputSchema, unbanUserInputSchema } from "@/lib/universal/schema/staff-users";
import { createServerFn } from "@tanstack/react-start";

/**
 * Ban a user from the market.
 * They stay signed in and keep the trades they already have, but can't start another.
 * The ban, its sweep (banFromMarket) and its record (recordBan) commit together, then the offers it
 * ended are published.
 */
export const $banFromMarket = createServerFn({ method: "POST" })
  .middleware([staffMiddleware({ user: ["market-ban"] })])
  .validator(banUserInputSchema)
  .handler(async ({ data, context }) => {
    const staffId = context.session.user.id;
    await guardUserChange({ id: staffId, role: context.role }, data.userId, { kind: "ban" });

    const endedIds = await db.transaction(async (tx) => {
      const ended = await banFromMarket(tx, data);
      await recordBan(tx, staffId, "user:market-ban", data);
      return ended;
    });
    await publishTradeUpdates(endedIds);
  });

/**
 * Lift a user's market ban. Nothing is recorded when another staff member lifted it first.
 */
export const $liftMarketBan = createServerFn({ method: "POST" })
  .middleware([staffMiddleware({ user: ["market-ban"] })])
  .validator(unbanUserInputSchema)
  .handler(async ({ data, context }) => {
    const staffId = context.session.user.id;
    await guardUserChange({ id: staffId, role: context.role }, data.userId, { kind: "unban" });

    await db.transaction(async (tx) => {
      if (await liftMarketBan(tx, data.userId)) {
        await recordStaffAudit(tx, {
          staffId,
          action: "user:market-unban",
          userId: data.userId,
        });
      }
    });
  });
