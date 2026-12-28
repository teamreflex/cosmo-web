import { withWantMatch } from "@/lib/server/objekts/filters.server";
import {
  collectionFilters,
  fetchOwnedObjektsPage,
} from "@/lib/server/objekts/owned-objekts.server";
import { withMatchVersions } from "@/lib/server/objekts/reprints.server";
import { userCollectionBackendSchema } from "@/lib/universal/parsers";
import { objektVersions } from "@apollo/cosmo/reprints";
import { MAX_CHOICE_OPTIONS } from "@apollo/trades/caps";
import { slugSchema, versionSchema } from "@apollo/trades/listing";
import { MAX_RANGE_CLAUSES, rangeFilterSchema } from "@apollo/trades/range";
import { createServerFn } from "@tanstack/react-start";
import { or } from "drizzle-orm";
import * as z from "zod";

/**
 * Fetch a user's objekts from the indexer with given filters.
 */
export const $fetchObjektsBlockchain = createServerFn({ method: "GET" })
  .validator(userCollectionBackendSchema)
  .handler(({ data }) => fetchOwnedObjektsPage(data, collectionFilters(data)));

/**
 * Fetch a user's objekts that a want row takes, with given filters narrowing
 * inside it: what any of its `matches` (WantMatch) covers, as fitsWant()
 * matches them. POST, since the row can outgrow a URL.
 */
export const $fetchRangeFilterObjekts = createServerFn({ method: "POST" })
  .validator(
    userCollectionBackendSchema.extend({
      matches: z
        .array(
          z
            .object({
              ranges: z.array(rangeFilterSchema).max(MAX_RANGE_CLAUSES),
              slugs: z.array(slugSchema).max(MAX_CHOICE_OPTIONS),
              version: versionSchema,
            })
            .refine(({ ranges, slugs }) => ranges.length > 0 || slugs.length > 0, {
              error: "A want row needs a range or a collection",
            }),
        )
        .min(1)
        // one per version, and one for either
        .max(objektVersions.length + 1),
    }),
  )
  .handler(async ({ data }) =>
    fetchOwnedObjektsPage(
      data,
      [
        ...collectionFilters(data),
        or(...data.matches.map(({ ranges, slugs }) => withWantMatch(ranges, slugs))),
      ],
      await withMatchVersions(data.address.toLowerCase(), data.matches),
    ),
  );
