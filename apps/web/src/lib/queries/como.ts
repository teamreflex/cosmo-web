import { $fetchComoDrops, $fetchTokenBalances } from "@/lib/functions/como";
import { queryOptions } from "@tanstack/react-query";

export const fetchComoDropsQuery = (address: string) =>
  queryOptions({
    queryKey: ["como-calendar", address],
    queryFn: () => $fetchComoDrops({ data: { address } }),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });

export const tokenBalancesQuery = (address: string) =>
  queryOptions({
    queryKey: ["como-balances", address],
    queryFn: () => $fetchTokenBalances({ data: { address } }),
    refetchOnWindowFocus: false,
  });
