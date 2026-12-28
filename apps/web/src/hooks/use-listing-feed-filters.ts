import type { CosmoFilters, PropsWithFilters, SetCosmoFilters } from "@/hooks/use-cosmo-filters";
import { resolveUpdate } from "@/lib/client/filters";
import { countActiveListingFilters, type ListingFeedSearch } from "@/lib/universal/parsers";
import type { ListingType } from "@apollo/trades/listing";
import { getRouteApi } from "@tanstack/react-router";

const route = getRouteApi("/market/");

/**
 * The search keys one side of the feed's filters writes to.
 */
type SideKeys = {
  season: "season" | "want_season";
  member: "member" | "want_member";
  class: "class" | "want_class";
  on_offline: "on_offline" | "want_on_offline";
  collectionNo: "collectionNo" | "want_collectionNo";
  artist: "artist" | "want_artist";
  version: "version" | "want_version";
};

export const offeringKeys = {
  season: "season",
  member: "member",
  class: "class",
  on_offline: "on_offline",
  collectionNo: "collectionNo",
  artist: "artist",
  version: "version",
} satisfies SideKeys;

export const wantKeys = {
  season: "want_season",
  member: "want_member",
  class: "want_class",
  on_offline: "want_on_offline",
  collectionNo: "want_collectionNo",
  artist: "want_artist",
  version: "want_version",
} satisfies SideKeys;

function readSide(keys: SideKeys, search: ListingFeedSearch): CosmoFilters {
  return {
    season: search[keys.season],
    member: search[keys.member],
    class: search[keys.class],
    on_offline: search[keys.on_offline],
    collectionNo: search[keys.collectionNo],
    artist: search[keys.artist],
    version: search[keys.version],
  };
}

/**
 * The search params a chip's update writes. Only the keys the update names
 * change, so clearing one column leaves the others alone; a cleared column
 * is undefined, which leaves the URL rather than reading `null` there.
 */
function writeSide(keys: SideKeys, input: Partial<CosmoFilters>) {
  const search: ListingFeedSearch = {};
  if ("season" in input) search[keys.season] = input.season ?? undefined;
  if ("member" in input) search[keys.member] = input.member ?? undefined;
  if ("class" in input) search[keys.class] = input.class ?? undefined;
  if ("on_offline" in input) {
    search[keys.on_offline] = input.on_offline ?? undefined;
  }
  if ("collectionNo" in input) {
    search[keys.collectionNo] = input.collectionNo ?? undefined;
  }
  if ("artist" in input) search[keys.artist] = input.artist ?? undefined;
  if ("version" in input) search[keys.version] = input.version ?? undefined;
  return search;
}

/**
 * One side of the feed's filters in the shape the objekt filter chips take,
 * so the same chips drive the Offering keys and the `want_` keys.
 */
export function useFeedSideFilters(keys: SideKeys): PropsWithFilters {
  const navigate = route.useNavigate();
  const filters = route.useSearch({
    structuralSharing: true,
    select: (search) => readSide(keys, search),
  });

  const setFilters: SetCosmoFilters = (input) => {
    void navigate({
      search: (prev) => ({
        ...prev,
        ...writeSide(keys, resolveUpdate(input, filters)),
      }),
      replace: true,
    });
  };

  return { filters, setFilters };
}

/**
 * The listing type the feed shows, undefined for every type, and its
 * setter.
 */
export function useListingTypeFilter() {
  const navigate = route.useNavigate();
  const type = route.useSearch({ select: (search) => search.type });

  function setType(next: ListingType | undefined) {
    void navigate({
      search: (prev) => ({ ...prev, type: next }),
      replace: true,
    });
  }

  return { type, setType };
}

/**
 * How many filter columns narrow either side of the feed, and a reset that
 * clears them.
 */
export function useListingFeedFilters() {
  const navigate = route.useNavigate();
  const search = route.useSearch();

  function reset() {
    void navigate({ search: {}, replace: true });
  }

  return {
    count: countActiveListingFilters(search),
    reset,
  };
}
