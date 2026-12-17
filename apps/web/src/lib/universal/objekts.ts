import type { Collection, Transfer } from "@apollo/database/indexer/types";
import type { Era, Event } from "@apollo/database/web/types";
import type { CollectionDocument } from "./schema/search";

// alias the indexer type
export type IndexedObjekt = Collection;

/**
 * A collection from either source the objekt index reads: an indexer row, or
 * the row's search document.
 */
export type IndexedCollection = IndexedObjekt | CollectionDocument;

// collections per page of a profile's grouped view
export const GROUPS_PER_PAGE = 30;

export type ObjektResponse<T extends IndexedCollection> = {
  hasNext: boolean;
  total: number;
  objekts: T[];
  nextStartAfter: number | undefined;
};

// metadata
export interface CollectionDataEvent extends Pick<
  Event,
  "id" | "slug" | "name" | "eventType" | "twitterUrl" | "description"
> {
  era: Pick<Era, "id" | "slug" | "name" | "spotifyAlbumArt" | "imageUrl">;
}

export type ObjektCollectionData = {
  id: number;
  collectionId: string;
  description: string | null;
  event: CollectionDataEvent | null;
};

export type PriceStats = {
  medianPriceUsd: number;
  listingCount: number;
  minPriceUsd: number;
  maxPriceUsd: number;
  updatedAt: string;
};

export type ObjektMetadata = {
  total: number;
  transferable: number;
  percentage: number;
  unobtainable: boolean;
  data: ObjektCollectionData | undefined;
  priceStats: PriceStats | null;
};

export const priceHistoryRanges = ["7d", "30d", "90d", "all"] as const;
export type PriceHistoryRange = (typeof priceHistoryRanges)[number];
// the range the pricing tab opens on
export const defaultPriceHistoryRange: PriceHistoryRange = "30d";

export const priceHistoryRangeDays = {
  "7d": 7,
  "30d": 30,
  "90d": 90,
} satisfies Record<Exclude<PriceHistoryRange, "all">, number>;

export type PriceHistoryPoint = {
  date: string;
  floorUsd: number;
  medianUsd: number;
  listingCount: number;
};

/**
 * With fewer snapshots than this the range toggle is locked to all, and the
 * chart marks each point, since the lines are too short to read on their own.
 */
export const SPARSE_PRICE_HISTORY = 8;

export type PriceHistory = {
  points: PriceHistoryPoint[];
  /**
   * The first snapshot and how many there are across every range, or null
   * when the collection has never been snapshotted.
   */
  tracking: { since: string; snapshots: number } | null;
};

export type SerialTransfer = Transfer & {
  fromUsername: string | null;
  toUsername: string | null;
};

export type SerialObjekt = {
  username: string | null;
  // R2 key of the owner's profile picture, null when they have none
  avatar: string | null;
  address: string;
  serial: number;
  transfers: SerialTransfer[];
};

/**
 * One serial of a collection and the nearest serials that exist on either side of it.
 * Serials have gaps, mostly in physical collections, so stepping goes through these.
 */
export type SerialLookup = {
  // null when no objekt in the collection has the serial
  objekt: SerialObjekt | null;
  previous: number | null;
  next: number | null;
};
