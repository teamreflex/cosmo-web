import { $fetchMyListings } from "@/lib/functions/listing-feed";
import {
  $fetchOfferedTokenRefusals,
  $fetchRangeMatchCounts,
  $fetchTradeListing,
  $fetchTradeTokenStates,
} from "@/lib/functions/trade-listings";
import type { ListingFeedCursor } from "@/lib/universal/schema/listing-feed";
import type { RangeMatchCounts } from "@/lib/universal/trade-listings";
import type { RangeFilter } from "@apollo/trades/range";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";

/**
 * Every listing-page query. Their answers depend on who is signed in, so
 * removeViewerQueries clears the prefix on account changes, and listing
 * actions invalidate it.
 */
export const tradeListingKey = ["trade-listing"] as const;

// one listing page's answers, for every account a candidate read it as
export const tradeListingDetailKey = (id: string) =>
  [...tradeListingKey, "detail", id] as const;

/**
 * The listing page: the public listing and the viewer's side of it in one
 * answer, a candidate's read for the account `address` names, else their
 * primary.
 */
export const tradeListingQuery = (id: string, address?: string) =>
  queryOptions({
    queryKey: [...tradeListingDetailKey(id), address ?? null],
    queryFn: ({ signal }) =>
      $fetchTradeListing({ signal, data: { listingId: id, address } }),
    staleTime: 1000 * 30,
  });

/**
 * The locked tokens of one of the viewer's accounts and the tokens in its
 * live trades, which the composer and the claim's pickers grey out; editing
 * a listing names it, so the objekts live in its own trades stay pickable.
 * Keyed under tradeListingKey, so it goes with the account that read it.
 */
export const tradeTokenStatesQuery = (
  address: string,
  editedListing?: string,
) =>
  queryOptions({
    queryKey: [
      ...tradeListingKey,
      "token-states",
      address,
      editedListing ?? null,
    ],
    queryFn: ({ signal }) =>
      $fetchTradeTokenStates({
        signal,
        data: { address, listingId: editedListing },
      }),
    select: ({ locked, live }) => ({
      locked: new Set(locked),
      live: new Set(live),
    }),
    staleTime: 1000 * 30,
  });

/**
 * Why the viewer couldn't offer each of these objekts from one of their
 * accounts right now, by token id; tokens they can offer are left out.
 * Editing a listing names it, so its own trades don't refuse its objekts.
 * Keyed under tradeListingKey, since the answer depends on whose objekts
 * they are.
 */
export const offeredTokenRefusalsQuery = (
  address: string,
  tokenIds: readonly number[],
  editedListing?: string,
) =>
  queryOptions({
    queryKey: [
      ...tradeListingKey,
      "offered-refusals",
      address,
      tokenIds.toSorted((a, b) => a - b),
      editedListing ?? null,
    ],
    queryFn: ({ signal }) =>
      $fetchOfferedTokenRefusals({
        signal,
        data: { address, tokenIds: [...tokenIds], listingId: editedListing },
      }),
    select: (refusals) =>
      new Map(refusals.map((refusal) => [refusal.tokenId, refusal.reason])),
    staleTime: 1000 * 30,
  });

// the counts for the row at `index`, of the counts fetched for every row in order
function matchCount(counts: readonly RangeMatchCounts[], index: number) {
  const count = counts[index];
  if (count === undefined) throw new Error(`no match count for range ${index}`);
  return count;
}

/**
 * How many collections a range row covers, in total and per range. It's
 * keyed by the row's whole set of ranges, so a row costs one indexer query
 * however many ranges it holds.
 */
export const rangeMatchCountQuery = (ranges: readonly RangeFilter[]) =>
  queryOptions({
    queryKey: ["trade-range-matches", ranges],
    queryFn: async ({ signal }) => {
      const counts = await $fetchRangeMatchCounts({
        signal,
        data: [[...ranges]],
      });
      return matchCount(counts, 0);
    },
    staleTime: 1000 * 60 * 5,
  });

/**
 * rangeMatchCountQuery for each of a listing's range rows, under the same
 * keys. Fetches started together share one request for every row; once it
 * settles, a retry or refetch makes a new one.
 */
export function rangeMatchCountQueries(
  rows: readonly (readonly RangeFilter[])[],
) {
  let request: Promise<RangeMatchCounts[]> | undefined;
  return rows.map((ranges, index) => ({
    ...rangeMatchCountQuery(ranges),
    queryFn: async () => {
      request ??= $fetchRangeMatchCounts({
        data: rows.map((row) => [...row]),
      }).finally(() => {
        request = undefined;
      });
      const counts = await request;
      return matchCount(counts, index);
    },
  }));
}

/**
 * The viewer's open listings on My trades, a page at a time. Nothing
 * pushes offers to a poster, so it refetches whenever the window regains
 * focus.
 */
export const myListingsQuery = () =>
  infiniteQueryOptions({
    queryKey: [...tradeListingKey, "mine"],
    queryFn: ({ signal, pageParam }) =>
      $fetchMyListings({ signal, data: { cursor: pageParam } }),
    initialPageParam: firstPage,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    refetchOnWindowFocus: "always",
  });

/**
 * The first page has no cursor. Typed as the cursor union so the query
 * infers its page param from it.
 */
const firstPage: ListingFeedCursor | undefined = undefined;
