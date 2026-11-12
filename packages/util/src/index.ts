/**
 * lowercases the incoming address
 * necessary due to archives returning addresses in lowercase
 */
export const addr = (address: string) => address.toLowerCase();

/**
 * Check if an address is valid.
 */
export function isAddress(address: string) {
  return /^0x[a-fA-F0-9]{40}$/g.test(address);
}

/**
 * Nullable string compare.
 */
export function isEqual(a?: string, b?: string) {
  return (
    a !== undefined && b !== undefined && a.toLowerCase() === b.toLowerCase()
  );
}

// length in code points, as Postgres counts it, so an astral emoji counts once
export function textLength(text: string) {
  return Array.from(text).length;
}

/**
 * Truncate an address for display, e.g. 0xa584…a98d.
 */
export function shortAddress(address: string) {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

/**
 * Addresses that may need special handling.
 */
export const Addresses = {
  NULL: addr("0x0000000000000000000000000000000000000000"),
  /**
   * TODO(AP-32): the Base spin account. This is the Abstract one; the Base
   * one is whichever account objekts are sent to when spun, seen once COSMO
   * is back up.
   */
  SPIN: addr("0xD3D5f29881ad87Bb10C1100e2c709c9596dE345F"),
  /**
   * TODO: the objekt, COMO and gravity proxies on Base mainnet, from MODHAUS'
   * deployment there. The null address stands in until they exist, and the
   * indexer refuses to start while it does.
   */
  OBJEKT: addr("0x0000000000000000000000000000000000000000"),
  COMO: addr("0x0000000000000000000000000000000000000000"),
  GRAVITY: addr("0x0000000000000000000000000000000000000000"),
};

/**
 * Chains COSMO has run on, oldest first.
 */
export const chains = ["polygon", "abstract", "base"] as const;
export type Chain = (typeof chains)[number];

/**
 * When COSMO moved from Polygon to Abstract: the first Abstract transfer
 * that wasn't a mint.
 */
export const ABSTRACT_START = new Date("2025-04-18T11:24:00Z");

/**
 * When COSMO moved from Abstract to Base: Base block 67086948, just before MODHAUS re-minted
 * every balance and objekt there. COSMO's last Abstract log is older, and every Base mint,
 * including objekts that only exist on Base, is newer.
 */
export const BASE_START = new Date("2026-12-07T01:42:45Z");

/**
 * The chain COSMO ran on at a point in time.
 */
export function chainAt(timestamp: Date | string | number): Chain {
  const at = new Date(timestamp);
  if (at < ABSTRACT_START) {
    return "polygon";
  }
  return at < BASE_START ? "abstract" : "base";
}

/**
 * Chunk an array into chunks of a given size.
 */
export async function chunk<T>(
  arr: T[],
  chunkSize: number,
  callback: (chunk: T[]) => Promise<void>,
) {
  for (let i = 0; i < arr.length; i += chunkSize) {
    const chunk = arr.slice(i, i + chunkSize);
    await callback(chunk);
  }
}

/**
 * Default grid columns
 */
export const GRID_COLUMNS = 5;

/**
 * Collection data source.
 */
export const collectionDataSources = [
  "blockchain",
  "blockchain-groups",
] as const;
export type CollectionDataSource = (typeof collectionDataSources)[number];

/**
 * Slugify a string for objekt collection IDs.
 */
export function slugifyObjekt(collectionId: string): string {
  return (
    collectionId
      .toLowerCase()
      // replace diacritics
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      // remove non-alphanumeric characters
      .replace(/[^\w\s-]/g, "")
      // replace spaces with hyphens
      .replace(/\s+/g, "-")
  );
}

/**
 * Slugify a string for general use (era/event names, etc.).
 */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/^-+|-+$/g, ""); // trim leading/trailing hyphens
}

/**
 * Combine an artist's index with a member's per-artist order into a single
 * sortable value, grouping members by artist before their debut order.
 */
export function memberSortOrder(artistIndex: number, memberOrder: number) {
  return (artistIndex + 1) * 1000 + memberOrder;
}

/**
 * A serial's digits, zero-padded to five, for text that supplies its own #.
 */
export function padSerial(serial: number) {
  return serial.toString().padStart(5, "0");
}

/**
 * A serial as COSMO prints it, e.g. #00217.
 */
export function formatSerial(serial: number) {
  return `#${padSerial(serial)}`;
}

/**
 * A COSMO account without a nickname goes by its address, shown shortened.
 */
export function accountName(name: string) {
  return isAddress(name) ? shortAddress(name) : name;
}

/**
 * Whether no key appears twice.
 */
export function isDistinct(keys: readonly (string | number)[]) {
  return new Set(keys).size === keys.length;
}
