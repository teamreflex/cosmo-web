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
    select: (account) => {
      const ban = account?.user.marketBan ?? null;
      // the account isn't refetched, so a timed ban can run out while the tab stays open
      return ban !== null && ban.until !== null && ban.until <= new Date() ? null : ban;
    },
  });
  return data;
}
