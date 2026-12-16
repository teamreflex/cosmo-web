import { validArtists } from "@apollo/cosmo/types/common";
import * as z from "zod";

export const gridLedgerSchema = z.object({
  address: z.string(),
  artist: z.enum(validArtists),
});

export type GridLedgerParams = z.infer<typeof gridLedgerSchema>;

// the collections of one edition: at most eight numbers, each as an A and a Z collection
export const gridCollectionsSchema = z.object({
  slugs: z.array(z.string().min(1)).min(1).max(16),
});
