import { withWantMatch } from "@/lib/server/objekts/filters.server";
import {
  collectionFilters,
  fetchOwnedObjektsPage,
} from "@/lib/server/objekts/owned-objekts.server";
import { userCollectionBackendSchema } from "@/lib/universal/parsers";
import { MAX_CHOICE_OPTIONS } from "@apollo/trades/caps";
import { slugSchema } from "@apollo/trades/listing";
import { MAX_RANGE_CLAUSES, rangeFilterSchema } from "@apollo/trades/range";
import { createServerFn } from "@tanstack/react-start";
import * as z from "zod";

/**
 * Fetch a user's objekts from the indexer with given filters.
 */
export const $fetchObjektsBlockchain = createServerFn({ method: "GET" })
  .validator(userCollectionBackendSchema)
  .handler(({ data }) => fetchOwnedObjektsPage(data, collectionFilters(data)));

/**
 * Fetch a user's objekts that a want row takes, with given filters narrowing
 * inside it: those any of its `ranges` covers, or the collections its `slugs`
 * name, as fitsWant() matches them. POST, since the row can outgrow a URL.
 */
export const $fetchRangeFilterObjekts = createServerFn({ method: "POST" })
  .validator(
    userCollectionBackendSchema
      .extend({
        ranges: z.array(rangeFilterSchema).max(MAX_RANGE_CLAUSES),
        slugs: z.array(slugSchema).max(MAX_CHOICE_OPTIONS),
      })
      .refine((data) => data.ranges.length > 0 || data.slugs.length > 0, {
        message: "A want row needs a range or a collection",
      }),
  )
  .handler(({ data }) =>
    fetchOwnedObjektsPage(data, [
      ...collectionFilters(data),
      withWantMatch(data.ranges, data.slugs),
    ]),
  );
