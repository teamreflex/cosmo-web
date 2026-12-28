import type { CosmoMemberBFF } from "@apollo/cosmo/types/artists";
import { type QueryClient, queryOptions } from "@tanstack/react-query";
import type { AnyRouter } from "@tanstack/react-router";
import { $fetchArtists } from "../functions/artists";
import {
  $fetchCurrentAccount,
  $fetchFilterData,
  $fetchSelectedArtists,
  $fetchTargetAccount,
} from "../functions/core";
import { accountDeletionQuery, cosmoUnlinkKey } from "./account";
import { feedbackPrefix } from "./feedback";
import { notificationsListQuery, unreadNotificationsQuery } from "./notifications";
import { pinsKey } from "./profile";
import { tradeListingKey } from "./trade-listings";
import { tradesKey } from "./trades";

/**
 * Fetch the filter data.
 */
export const filterDataQuery = queryOptions({
  queryKey: ["filter-data"],
  queryFn: ({ signal }) => $fetchFilterData({ signal }),
  staleTime: Infinity,
  refetchOnWindowFocus: false,
  refetchOnMount: false,
});

/**
 * Fetch the current user account.
 */
export const currentAccountQuery = queryOptions({
  queryKey: ["current-account"],
  queryFn: ({ signal }) => $fetchCurrentAccount({ signal }),
  staleTime: Infinity,
  refetchOnWindowFocus: false,
  refetchOnMount: false,
});

/**
 * Removes the staff data (every query keyed under "admin"), the viewer's
 * account-deletion and COSMO unlink checks, their notifications, the listing
 * pages and their trades, whose answers depend on who is signed in although
 * their keys don't name them. Email sign-in and sign-up, account deletion and a chat that finds the
 * session ended call it, so the next account on the tab never reads the previous one's cache. Sign-out
 * reloads the page instead.
 */
export function removeViewerQueries(queryClient: QueryClient) {
  queryClient.removeQueries({ queryKey: ["admin"] });
  queryClient.removeQueries({ queryKey: accountDeletionQuery.queryKey });
  queryClient.removeQueries({ queryKey: cosmoUnlinkKey });
  queryClient.removeQueries({ queryKey: notificationsListQuery.queryKey });
  queryClient.removeQueries({ queryKey: unreadNotificationsQuery.queryKey });
  queryClient.removeQueries({ queryKey: tradeListingKey });
  queryClient.removeQueries({ queryKey: tradesKey });
}

// every profile's account, each keyed under it by the lowercased route param
const targetAccountKey = ["target-account"] as const;

/**
 * Refreshes everything that names the viewer by their links, after a link,
 * unlink or primary switch here or in another tab: the current account,
 * every profile's owner and linked accounts, the feedback totals their links
 * sum to, the pins an unlink deleted, the listing pages, which read a
 * candidate as their primary, and then the loaders that returned them.
 * Profiles, pins and listing pages off screen are dropped rather than marked
 * stale, since their loaders read them as "static".
 */
export async function refetchLinks(
  queryClient: QueryClient,
  router: Pick<AnyRouter, "invalidate">,
) {
  for (const queryKey of [targetAccountKey, pinsKey, tradeListingKey]) {
    queryClient.removeQueries({ queryKey, type: "inactive" });
  }
  await queryClient.invalidateQueries({
    queryKey: currentAccountQuery.queryKey,
  });
  for (const queryKey of [targetAccountKey, feedbackPrefix, pinsKey, tradeListingKey]) {
    await queryClient.invalidateQueries({ queryKey });
  }
  await router.invalidate();
}

/**
 * Fetch the target account.
 */
export const targetAccountQuery = (identifier: string) => {
  const lower = identifier.toLowerCase();
  return queryOptions({
    queryKey: [...targetAccountKey, lower],
    queryFn: ({ signal }) => $fetchTargetAccount({ signal, data: { identifier: lower } }),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });
};

/**
 * Fetch the artists.
 */
export const artistsQuery = queryOptions({
  queryKey: ["artists"],
  queryFn: ({ signal }) => $fetchArtists({ signal }),
  select: (data) => {
    const memberMap: Record<string, CosmoMemberBFF> = {};
    for (const artist of Object.values(data.artists)) {
      for (const member of artist.artistMembers) {
        memberMap[member.name.toLowerCase()] = member;
      }
    }

    return {
      artists: data.artists,
      // every artist list in the app derives from this one, so they all share its order
      artistList: Object.values(data.artists).toSorted((a, b) => a.comoTokenId - b.comoTokenId),
      members: memberMap,
    };
  },
  staleTime: Infinity,
  refetchOnWindowFocus: false,
  refetchOnMount: false,
});

/**
 * Fetch the selected artists.
 */
export const selectedArtistsQuery = queryOptions({
  queryKey: ["selected-artists"],
  queryFn: () => $fetchSelectedArtists(),
  staleTime: Infinity,
  refetchOnWindowFocus: false,
  refetchOnMount: false,
});
