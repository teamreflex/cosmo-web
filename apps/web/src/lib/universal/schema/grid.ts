import { validArtists } from "@apollo/cosmo/types/common";
import * as z from "zod";

// an artist's grids for an address, or one member's
export const gridSummarySchema = z.object({
  address: z.string(),
  artist: z.enum(validArtists),
  member: z.string().min(1).optional(),
});

// one member's season, the detail the grid page opens
export const gridSeasonSchema = gridSummarySchema.extend({
  member: z.string().min(1),
  season: z.string().min(1),
});

// the collections of one edition: at most eight numbers, each as an A and a Z collection
export const gridCollectionsSchema = z.object({
  slugs: z.array(z.string().min(1)).min(1).max(16),
});
