import {
  fetchGridCatalog,
  fetchGridCollections,
  fetchGridMembers,
  fetchGridSourceTokens,
  fetchOwnedGridCounts,
} from "@/lib/server/grid.server";
import type { GridSummary, SeasonLedger } from "@/lib/universal/grid";
import { buildGridLedger, hasUnits, summarizeGrid } from "@/lib/universal/grid";
import {
  gridCollectionsSchema,
  gridSeasonSchema,
  gridSummarySchema,
} from "@/lib/universal/schema/grid";
import { Addresses, isEqual } from "@apollo/util";
import { createServerFn } from "@tanstack/react-start";

/**
 * Fetch the grid summary for an address and artist: every member and season it holds, with
 * counts alone, which is all the page shows before a season is opened. Naming a member counts
 * only theirs, which is all their own page shows. Public read, like progress.
 */
export const $fetchGridSummary = createServerFn({ method: "GET" })
  .validator(gridSummarySchema)
  .handler(async ({ data }): Promise<GridSummary> => {
    // the SPIN account holds millions of objekts and never grids; skip it
    if (isEqual(data.address, Addresses.SPIN)) {
      return { members: [], units: hasUnits(data.artist) ? [] : null };
    }

    return summarizeGrid(
      buildGridLedger({
        artist: data.artist,
        catalog: await fetchGridCatalog(data.artist),
        owned: await fetchOwnedGridCounts(
          data.address,
          data.artist,
          // a unit pairs members, so one member's unit panel counts every member's
          data.member === undefined || hasUnits(data.artist)
            ? undefined
            : { member: data.member },
        ),
        sourceTokens: [],
        memberOrder: await fetchGridMembers(data.artist),
      }),
    );
  });

/**
 * Fetch one member's season for an address: its editions with every number pool, reward and
 * source token. Null when the address holds nothing grid-relevant there. Public read, like the
 * summary.
 */
export const $fetchGridSeason = createServerFn({ method: "GET" })
  .validator(gridSeasonSchema)
  .handler(async ({ data }): Promise<SeasonLedger | null> => {
    if (isEqual(data.address, Addresses.SPIN)) return null;

    return (
      buildGridLedger({
        artist: data.artist,
        catalog: await fetchGridCatalog(data.artist),
        owned: await fetchOwnedGridCounts(data.address, data.artist, data),
        sourceTokens: await fetchGridSourceTokens(
          data.address,
          data.artist,
          data,
        ),
        // the rows are one member's, which leaves nothing to order
        memberOrder: [],
      }).members[0]?.seasons[0] ?? null
    );
  });

/**
 * Fetch the collections of one edition's numbers, for the cards of a listing drafted from the
 * grid. Public read, like the summary.
 */
export const $fetchGridCollections = createServerFn({ method: "GET" })
  .validator(gridCollectionsSchema)
  .handler(({ data }) => fetchGridCollections(data.slugs));
