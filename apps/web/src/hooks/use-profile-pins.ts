import { pinsKey, pinsQuery } from "@/lib/queries/profile";
import { isBinderPin } from "@/lib/universal/binders";
import type { ProfilePin } from "@/lib/universal/binders";
import { useQueryClient } from "@tanstack/react-query";
import { useParams } from "@tanstack/react-router";

/**
 * The pins query of the profile on screen, keyed by the route param as the
 * profile's loader keys it. The pin grid follows this query, so a pin change
 * made anywhere on the profile is written into it. Off a profile, or before
 * the pins have loaded, there's nothing to write to.
 */
export function usePinsCache() {
  const queryClient = useQueryClient();
  const username = useParams({
    strict: false,
    select: (params) => params.username,
  });

  function update(change: (pins: ProfilePin[]) => ProfilePin[]) {
    if (username === undefined) return;
    queryClient.setQueryData(pinsQuery(username).queryKey, (pins) =>
      pins === undefined ? undefined : change(pins),
    );
  }

  /**
   * Refetch every cached profile's pins that pin a binder, after a change to
   * how it looks. A binder shows on each of its owner's profiles, any of
   * which may pin it, and a profile never refetches its pins by itself, so
   * they're refetched here even when nothing is showing them.
   */
  function refreshBinder(binderId: string) {
    for (const [queryKey, pins] of queryClient.getQueriesData<ProfilePin[]>({
      queryKey: pinsKey,
    })) {
      if (pins?.some(isBinderPin(binderId))) {
        void queryClient.invalidateQueries({
          queryKey,
          exact: true,
          refetchType: "all",
        });
      }
    }
  }

  return { update, refreshBinder };
}
