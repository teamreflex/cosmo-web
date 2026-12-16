import {
  fetchGridCatalog,
  fetchGridCollections,
  fetchGridMembers,
  fetchGridSourceTokens,
  fetchOwnedGridCounts,
} from "@/lib/server/grid.server";
import type { GridLedger } from "@/lib/universal/grid";
import { buildGridLedger } from "@/lib/universal/grid";
import {
  gridCollectionsSchema,
  gridLedgerSchema,
} from "@/lib/universal/schema/grid";
import { Addresses, isEqual } from "@apollo/util";
import { createServerFn } from "@tanstack/react-start";

/**
 * Fetch the grid ledger for an address and artist. Public read, like progress.
 */
export const $fetchGridLedger = createServerFn({ method: "GET" })
  .validator(gridLedgerSchema)
  .handler(async ({ data }): Promise<GridLedger> => {
    // the SPIN account holds millions of objekts and never grids; skip it
    if (isEqual(data.address, Addresses.SPIN)) {
      return {
        artist: data.artist,
        members: [],
        units: data.artist === "idntt" ? [] : null,
      };
    }

    return buildGridLedger({
      artist: data.artist,
      catalog: await fetchGridCatalog(data.artist),
      owned: await fetchOwnedGridCounts(data.address, data.artist),
      sourceTokens: await fetchGridSourceTokens(data.address, data.artist),
      memberOrder: await fetchGridMembers(data.artist),
    });
  });

/**
 * Fetch the collections of one edition's numbers, for the cards of a listing drafted from the
 * grid. Public read, like the ledger.
 */
export const $fetchGridCollections = createServerFn({ method: "GET" })
  .validator(gridCollectionsSchema)
  .handler(({ data }) => fetchGridCollections(data.slugs));
