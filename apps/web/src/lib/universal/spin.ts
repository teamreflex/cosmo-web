import type { Collection } from "@apollo/database/indexer/types";
import { seasonSort } from "./seasons";

/**
 * The parts of a collection that decide whether a spin can mint it.
 */
export type SpinCollection = Pick<Collection, "artist" | "season" | "class">;

/**
 * Whether a spin of an objekt from the collection's own artist and season can mint it.
 * seasonSort() puts the newer season first, so a positive result means `season` is older.
 */
export function isSpinReward({ artist, season, class: className }: SpinCollection) {
  switch (className) {
    case "First":
    case "Basic":
    case "Premier":
      return true;
    case "Unit":
      // idntt spins stopped minting Unit class from Cool27, where a Unit is bought or from a grid
      return artist === "idntt" && seasonSort(season, "Cool27") > 0;
    case "Special":
      /**
       * tripleS spins stopped minting Special class from Binary02 and ARTMS spins from Ever01.
       */
      if (artist === "triples") return seasonSort(season, "Binary02") > 0;
      if (artist === "artms") return seasonSort(season, "Ever01") > 0;
      return true;
    default:
      return false;
  }
}
