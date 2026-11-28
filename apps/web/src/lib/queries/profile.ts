import { $fetchPins } from "@/lib/functions/pins";
import { queryOptions } from "@tanstack/react-query";

// every profile's pins query, each keyed under it by the profile's route param
export const pinsKey = ["pins"] as const;

export const pinsQuery = (username: string) =>
  queryOptions({
    queryKey: [...pinsKey, username],
    queryFn: () => $fetchPins({ data: { username } }),
    staleTime: Infinity,
    gcTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });
