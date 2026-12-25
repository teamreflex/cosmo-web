import type { BetterAuthPlugin } from "better-auth";
import { isBanActive } from "./guard";
import type { BanState } from "./guard";

/**
 * Stores a market ban on the user, which stops them starting trades and leaves the rest of the app
 * and the trades they already have alone.
 * Clients can't write the fields, and the reason never leaves the server.
 * The web app writes them itself, in the transaction that closes the user's listings and offers,
 * because Better Auth never shares its own transaction.
 */
export function marketBan() {
  return {
    id: "market-ban",
    schema: {
      user: {
        fields: {
          marketBannedAt: { type: "date", required: false, input: false },
          // null while banned means the ban never ends
          marketBanExpires: { type: "date", required: false, input: false },
          marketBanReason: { type: "string", required: false, input: false, returned: false },
        },
      },
    },
  } satisfies BetterAuthPlugin;
}

export type MarketBanState = {
  marketBannedAt: Date | null;
  marketBanExpires: Date | null;
};

/**
 * What decides whether a user can start a trade: both kinds of ban.
 */
export type TradingState = BanState & MarketBanState;

/**
 * The relational `columns` that load a TradingState.
 */
export const tradingColumns = {
  banned: true,
  banExpires: true,
  marketBannedAt: true,
  marketBanExpires: true,
} as const satisfies Record<keyof TradingState, true>;

export type MarketBan = {
  // null when it never ends
  until: Date | null;
};

/**
 * The market ban in force on a user, or null. A lapsed ban stays stored until the next one replaces
 * it, so never read `marketBannedAt` alone.
 */
export function activeMarketBan(user: MarketBanState, now: Date = new Date()): MarketBan | null {
  if (user.marketBannedAt === null) return null;
  return user.marketBanExpires === null || user.marketBanExpires > now
    ? { until: user.marketBanExpires }
    : null;
}

export type TradingRefusal = "forbidden" | "market_banned";

/**
 * Why a user can't start a trade, by posting, claiming, offering, countering or accepting, or null
 * when they can. Trades they already have only refuse a full ban (isBanActive()).
 */
export function tradingRefusal(user: TradingState, now: Date = new Date()): TradingRefusal | null {
  if (isBanActive(user, now)) return "forbidden";
  return activeMarketBan(user, now) === null ? null : "market_banned";
}

/**
 * The user columns a new market ban writes. `expiresIn` is its length in seconds, null for a
 * permanent one.
 */
export function marketBanValues(
  { reason, expiresIn }: { reason: string; expiresIn: number | null },
  now: Date = new Date(),
) {
  return {
    marketBannedAt: now,
    marketBanExpires: expiresIn === null ? null : new Date(now.getTime() + expiresIn * 1000),
    marketBanReason: reason,
  };
}

/**
 * The user columns lifting a market ban writes.
 */
export const liftedMarketBan = {
  marketBannedAt: null,
  marketBanExpires: null,
  marketBanReason: null,
} as const;
