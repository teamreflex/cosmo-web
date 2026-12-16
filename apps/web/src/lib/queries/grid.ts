import type { GridSummary } from "@/lib/universal/grid";
import type { ValidArtist } from "@apollo/cosmo/types/common";
import { queryOptions } from "@tanstack/react-query";
import {
  $fetchGridCollections,
  $fetchGridSeason,
  $fetchGridSummary,
} from "../functions/grid";

/**
 * Fetch the grid summary for an address and artist: every member's, or one member's. The
 * artist's summary holds each member's, so a member opened from the overview reads nothing more.
 */
export const gridSummaryQuery = (
  address: string,
  artist: ValidArtist,
  member?: string,
) =>
  queryOptions({
    queryKey: ["grid-summary", address, artist, member ?? null],
    queryFn: ({ signal, client }): GridSummary | Promise<GridSummary> =>
      (member === undefined
        ? undefined
        : client.getQueryData(gridSummaryQuery(address, artist).queryKey)) ??
      $fetchGridSummary({ signal, data: { address, artist, member } }),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });

/**
 * Fetch one member's season of an address's grids.
 */
export const gridSeasonQuery = (
  address: string,
  artist: ValidArtist,
  member: string,
  season: string,
) =>
  queryOptions({
    queryKey: ["grid-season", address, artist, member, season],
    queryFn: ({ signal }) =>
      $fetchGridSeason({ signal, data: { address, artist, member, season } }),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  });

/**
 * Fetch the collections of one edition's numbers, by slug.
 */
export const gridCollectionsQuery = (slugs: string[]) =>
  queryOptions({
    queryKey: ["grid-collections", slugs],
    queryFn: ({ signal }) => $fetchGridCollections({ signal, data: { slugs } }),
  });
