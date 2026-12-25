import { currentAccountQuery } from "@/lib/queries/core";
import type { MarketBan } from "@apollo/auth/market-ban";
import { useSuspenseQuery } from "@tanstack/react-query";

/**
 * The market ban in force on the signed-in user, or null.
 * It only decides what to show, since the server refuses a banned user's writes itself.
 */
export function useMarketBan(): MarketBan | null {
  const { data } = useSuspenseQuery({
    ...currentAccountQuery,
    select: (account) => account?.user.marketBan ?? null,
  });
  return data;
}
