import { ObjektNotFoundError } from "@/lib/client/objekt-util";
import { $findTradePartnersForList } from "@/lib/functions/lists";
import {
  $fetchObjektsBlockchain,
  $fetchRangeFilterObjekts,
} from "@/lib/functions/objekts/objekt-blockchain";
import { $fetchObjektsBlockchainGroups } from "@/lib/functions/objekts/objekt-blockchain-groups";
import { $fetchObjektsIndex } from "@/lib/functions/objekts/objekt-index";
import { $fetchObjektListEntries } from "@/lib/functions/objekts/objekt-list";
import { $fetchObjektSerial } from "@/lib/functions/objekts/objekt-serial";
import { $fetchPriceHistory } from "@/lib/functions/objekts/price-history";
import { $fetchTransfers } from "@/lib/functions/transfers";
import type {
  objektIndexFrontendSchema,
  objektListFrontendSchema,
  transfersFrontendSchema,
  userCollectionFrontendSchema,
} from "@/lib/universal/parsers";
import { normalizeFilters } from "@/lib/universal/parsers";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { type FetchError, ofetch } from "ofetch";
import type { z } from "zod";
import type { Objekt } from "../universal/objekt-conversion";
import {
  GROUPS_PER_PAGE,
  type IndexedCollection,
  type ObjektMetadata,
  type ObjektResponse,
  type PriceHistoryRange,
} from "../universal/objekts";
import type { WantMatch } from "../universal/trade-listings";
import { baseUrl } from "../utils";

/**
 * A page of the objekt index. Both index queries resolve to it, so the grid
 * takes whichever one the search picks.
 */
type ObjektIndexPage = ObjektResponse<IndexedCollection>;

/**
 * Object index: Searching via Typesense
 */
export function objektIndexTypesenseQuery(
  searchParams: z.infer<typeof objektIndexFrontendSchema>,
  selectedArtists: string[],
) {
  return infiniteQueryOptions({
    queryKey: [
      "objekt-index",
      "typesense",
      {
        ...normalizeFilters(searchParams),
        id: null, // should never trigger a refetch
        search: searchParams.search || null,
        artists: selectedArtists,
      },
    ],
    queryFn: async ({ pageParam }): Promise<ObjektIndexPage> => {
      const { getTypesenseResults } = await import("@/lib/client/typesense");
      return getTypesenseResults({
        query: searchParams.search || "",
        filters: {
          ...searchParams,
          artist: searchParams.artist,
          member: searchParams.member,
        },
        page: pageParam,
        artists: selectedArtists,
      });
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage) => lastPage?.nextStartAfter,
    staleTime: 1000 * 60 * 5,
    refetchOnMount: false,
  });
}

/**
 * Object index: Listing via blockchain
 */
export function objektIndexBlockchainQuery(
  searchParams: z.infer<typeof objektIndexFrontendSchema>,
  selectedArtists: string[],
) {
  return infiniteQueryOptions({
    queryKey: [
      "objekt-index",
      "blockchain",
      {
        ...normalizeFilters(searchParams),
        id: null, // should never trigger a refetch
        search: searchParams.search ?? null, // required to make the types happy
        artists: selectedArtists,
      },
    ],
    queryFn: ({ signal, pageParam }): Promise<ObjektIndexPage> => {
      return $fetchObjektsIndex({
        signal,
        data: {
          ...searchParams,
          page: pageParam,
          artists: selectedArtists,
        },
      });
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage?.nextStartAfter,
    staleTime: 1000 * 60 * 5,
    refetchOnMount: false,
  });
}

/**
 * User collection: Blockchain groups data source
 */
export function userCollectionBlockchainGroupsQuery(
  address: string,
  searchParams: z.infer<typeof userCollectionFrontendSchema>,
  selectedArtists: string[],
) {
  return infiniteQueryOptions({
    queryKey: [
      "collection",
      "blockchain-groups",
      address,
      {
        ...normalizeFilters(searchParams),
        search: searchParams.search || null,
        artists: selectedArtists,
      },
    ],
    queryFn: ({ signal, pageParam }) => {
      return $fetchObjektsBlockchainGroups({
        signal,
        data: {
          ...searchParams,
          address,
          page: pageParam,
          artists: selectedArtists,
        },
      });
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage, _, lastPageParam) =>
      lastPage?.collections.length === GROUPS_PER_PAGE
        ? lastPageParam + 1
        : undefined,
    staleTime: 1000 * 60 * 5,
    refetchOnMount: false,
  });
}

/**
 * User collection: Blockchain data source
 */
export function userCollectionBlockchainQuery(
  address: string,
  searchParams: z.infer<typeof userCollectionFrontendSchema>,
  selectedArtists: string[],
) {
  return collectionPagesQuery(
    "blockchain",
    address,
    searchParams,
    selectedArtists,
    (signal, data) => $fetchObjektsBlockchain({ signal, data }),
  );
}

/**
 * User collection held to a listing's want row, for its picker. Keyed under
 * "collection" beside the profile's pages without sharing them. It sends no
 * artists, since the row's match already holds the results to its own.
 */
export function rangeFilterObjektsQuery(
  address: string,
  searchParams: z.infer<typeof userCollectionFrontendSchema>,
  match: WantMatch,
) {
  return collectionPagesQuery(
    "range-filter",
    address,
    searchParams,
    [],
    (signal, data) =>
      $fetchRangeFilterObjekts({ signal, data: { ...data, ...match } }),
    match,
  );
}

/**
 * The infinite query every paged user collection source shares, so each
 * returns the same options type. `match` joins the key when there is one.
 */
function collectionPagesQuery(
  source: "blockchain" | "range-filter",
  address: string,
  searchParams: z.infer<typeof userCollectionFrontendSchema>,
  selectedArtists: string[],
  fetchPage: (
    signal: AbortSignal,
    data: z.infer<typeof userCollectionFrontendSchema> & {
      address: string;
      page: number;
      artists: string[];
    },
  ) => ReturnType<typeof $fetchObjektsBlockchain>,
  match?: WantMatch,
) {
  return infiniteQueryOptions({
    queryKey: [
      "collection",
      source,
      address,
      {
        ...normalizeFilters(searchParams),
        search: searchParams.search || null,
        artists: selectedArtists,
        ...match,
      },
    ],
    queryFn: ({ signal, pageParam }) =>
      fetchPage(signal, {
        ...searchParams,
        address,
        page: pageParam,
        artists: selectedArtists,
      }),
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage?.nextStartAfter,
    staleTime: 1000 * 60 * 5,
    refetchOnMount: false,
  });
}

/**
 * Partial key filter for invalidating all objekt list queries for a given list,
 * regardless of active sort/filter params.
 */
export function objektListQueryFilter(objektListId: string) {
  return { queryKey: ["objekt-list", objektListId] };
}

/**
 * Objekt list: Listing entries
 */
export function objektListQuery(
  objektListId: string,
  searchParams: z.infer<typeof objektListFrontendSchema>,
  selectedArtists: string[],
) {
  return infiniteQueryOptions({
    queryKey: [
      "objekt-list",
      objektListId,
      {
        ...normalizeFilters(searchParams),
        artists: selectedArtists,
      },
    ],
    queryFn: ({ signal, pageParam }) => {
      return $fetchObjektListEntries({
        signal,
        data: {
          ...searchParams,
          objektListId,
          page: pageParam,
          artists: selectedArtists,
        },
      });
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage?.nextStartAfter,
    staleTime: 1000 * 60 * 5,
  });
}

/**
 * Transfers: Listing entries with cursor-based pagination
 */
export function transfersQuery(
  address: string,
  searchParams: z.infer<typeof transfersFrontendSchema>,
  selectedArtists: string[],
  counterparty?: string,
) {
  return infiniteQueryOptions({
    queryKey: [
      "transfers",
      address,
      {
        ...normalizeFilters(searchParams),
        type: searchParams.type,
        outcome: searchParams.outcome,
        artists: selectedArtists,
        counterparty,
      },
    ],
    queryFn: ({ signal, pageParam }) => {
      return $fetchTransfers({
        signal,
        data: {
          ...searchParams,
          address,
          counterparty,
          cursor: pageParam,
          artists: selectedArtists,
        },
      });
    },
    initialPageParam: firstPage,
    getNextPageParam: (lastPage) => lastPage?.cursor,
    staleTime: 1000 * 60 * 5,
    refetchOnMount: false,
  });
}

/**
 * Objekt metadata: Fetching metadata about a collection
 */
export function objektMetadataQuery(slug: string) {
  return queryOptions({
    queryKey: ["collection-metadata", "metadata", slug],
    queryFn: ({ signal }) =>
      ofetch<ObjektMetadata>(`/api/objekts/metadata/${slug}`, {
        signal,
      }),
    retry: 1,
    staleTime: 1000 * 60 * 10,
  });
}

/**
 * Query options for the price history chart on the metadata dialog.
 */
export function objektPriceHistoryQuery(
  slug: string,
  range: PriceHistoryRange,
) {
  return queryOptions({
    queryKey: ["collection-metadata", "price-history", slug, range],
    queryFn: () => $fetchPriceHistory({ data: { slug, range } }),
    retry: 1,
    staleTime: 1000 * 60 * 60,
  });
}

/**
 * Query options for looking up a single objekt serial in the metadata dialog.
 */
export function objektSerialQuery(slug: string, serial: number) {
  return queryOptions({
    queryKey: ["objekt-serial", slug, serial],
    queryFn: ({ signal }) =>
      $fetchObjektSerial({ signal, data: { slug, serial } }),
    retry: 1,
  });
}

/**
 * Objekt metadata: Fetch a single objekt when routed to ?id=
 */
export function objektQuery(slug: string) {
  return queryOptions({
    queryKey: ["collection-metadata", "objekt", slug],
    queryFn: async () => {
      const url = new URL(`/api/objekts/by-slug/${slug}`, baseUrl());
      return await ofetch<Objekt.Collection>(url.toString()).catch(
        (error: FetchError) => {
          if (error.status === 404) {
            throw new ObjektNotFoundError("Objekt not found");
          }
          throw error;
        },
      );
    },
    retry: 1,
  });
}

/**
 * Mutual trade partners for a single live list. Sheet-only — opt-in fetch.
 */
export function listMatchesQuery(listId: string) {
  return queryOptions({
    queryKey: ["list-trade-partners", listId],
    queryFn: ({ signal }) =>
      $findTradePartnersForList({ signal, data: { listId } }),
    staleTime: 1000 * 60,
  });
}

/**
 * Collections matching a free-text search, for picking one exact collection.
 */
export function collectionSearchQuery(query: string) {
  return queryOptions({
    queryKey: ["collection-search", query],
    queryFn: async () => {
      const { searchCollections } = await import("@/lib/client/typesense");
      return searchCollections(query);
    },
    staleTime: 1000 * 60 * 5,
  });
}

/**
 * The first page has no cursor. Typed as the cursor union so the query
 * infers its page param from it.
 */
const firstPage: string | undefined = undefined;
