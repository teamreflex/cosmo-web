import type { reprintDecisions } from "@apollo/database/indexer/schema";
import type { Collection } from "@apollo/database/indexer/types";
import { collectionKind } from "@apollo/serial-estimation";

/**
 * When the Reprint Series (RS) went on sale: 2026-12-28 00:00 KST.
 */
export const REPRINT_START = new Date("2026-12-27T15:00:00Z");

/**
 * The artists and seasons with an RS.
 */
export const REPRINT_ARTISTS = ["triples", "artms"];
export const REPRINT_SEASONS = ["Atom01", "Binary01", "Cream01", "Divine01", "Ever01"];

/**
 * How long before its reward a spin can be.
 */
export const SPIN_WINDOW_MS = { min: 3 * 1000, max: 60 * 60 * 1000 };

/**
 * How far from its reward, before or after, a grid's locks can be. The two are separate
 * transactions, seen up to 4 seconds apart in either order.
 */
export const GRID_WINDOW_MS = 10 * 1000;

/**
 * A mint of a digital objekt in an RS season, after REPRINT_START.
 */
export type Mint = Pick<Collection, "slug" | "artist" | "season" | "member" | "class"> & {
  tokenId: string;
  to: string;
  timestamp: Date;
  como: number;
};

/**
 * An objekt sent to the spin account that no stored decision has claimed.
 */
export type Spin = Pick<Collection, "artist" | "season"> & {
  tokenId: string;
  from: string;
  timestamp: Date;
  // whether a stored decision says it is RS
  isReprint: boolean;
};

/**
 * A First class objekt made untransferable. One call locks all of a grid's, so they share a
 * timestamp.
 */
export type GridLock = Pick<Collection, "artist" | "season" | "member"> & {
  tokenId: string;
  owner: string;
  timestamp: Date;
  // whether a stored decision says it is RS
  isReprint: boolean;
};

type Decision =
  | { decidedBy: "bought"; isReprint: true }
  | { decidedBy: "spun"; isReprint: boolean; spunTokenId: string }
  | { decidedBy: "grid"; isReprint: boolean }
  | { decidedBy: "unknown"; isReprint: false };

const UNKNOWN: Decision = { decidedBy: "unknown", isReprint: false };

/**
 * Decide which of a batch's mints are RS. Neither COSMO's metadata nor the contract says, so it
 * follows from how each objekt was obtained, which the COMO paid out with it shows.
 *
 * Mints and spins come oldest first. An objekt is minted before it can be spun or locked, so by
 * the time a reward copies from one it is already decided. An objekt with no decision, because
 * it is physical or older than REPRINT_START, isn't RS.
 */
export function decideMints(
  mints: readonly Mint[],
  { spins, locks }: { spins: readonly Spin[]; locks: readonly GridLock[] },
) {
  const reprints = new Set(
    [...spins, ...locks].filter((objekt) => objekt.isReprint).map((objekt) => objekt.tokenId),
  );
  const claimed = new Set<string>();

  // the newest spin still without a reward that this mint can be the reward of
  const decideSpin = (mint: Mint): Decision => {
    const spin = spins.findLast((spin) => {
      const age = mint.timestamp.getTime() - spin.timestamp.getTime();
      return (
        age >= SPIN_WINDOW_MS.min &&
        age <= SPIN_WINDOW_MS.max &&
        spin.from === mint.to &&
        spin.artist === mint.artist &&
        spin.season === mint.season &&
        !claimed.has(spin.tokenId)
      );
    });
    if (spin === undefined) return UNKNOWN;

    claimed.add(spin.tokenId);
    return {
      decidedBy: "spun",
      isReprint: reprints.has(spin.tokenId),
      spunTokenId: spin.tokenId,
    };
  };

  /**
   * An account can complete a member's grid twice within seconds, so only the locks nearest the
   * mint count. Of two as near, the earlier, because the later grid's reward is still to come.
   */
  const decideGrid = (mint: Mint): Decision => {
    const distance = (lock: GridLock) =>
      Math.abs(lock.timestamp.getTime() - mint.timestamp.getTime());
    const nearby = locks
      .filter(
        (lock) =>
          distance(lock) <= GRID_WINDOW_MS &&
          lock.owner === mint.to &&
          lock.artist === mint.artist &&
          lock.season === mint.season &&
          lock.member === mint.member,
      )
      .toSorted(
        (a, b) => distance(a) - distance(b) || a.timestamp.getTime() - b.timestamp.getTime(),
      );
    const [nearest] = nearby;
    if (nearest === undefined) return UNKNOWN;

    return {
      decidedBy: "grid",
      isReprint: nearby.some(
        (lock) =>
          lock.timestamp.getTime() === nearest.timestamp.getTime() && reprints.has(lock.tokenId),
      ),
    };
  };

  const decide = (mint: Mint): Decision => {
    // spin rewards are minted without COMO, purchases and grid rewards with it
    if (mint.como === 0) return decideSpin(mint);

    // a digital objekt with reserved serials is a printed QR coupon being redeemed, never RS
    if (collectionKind(mint.slug, "online") === "reserved") return UNKNOWN;

    switch (mint.class) {
      case "First":
      case "Double":
        return { decidedBy: "bought", isReprint: true };
      case "Special":
        return decideGrid(mint);
      default:
        return UNKNOWN;
    }
  };

  return mints.map((mint) => {
    const decision = decide(mint);
    if (decision.isReprint) reprints.add(mint.tokenId);
    return {
      tokenId: mint.tokenId,
      mintedAt: mint.timestamp,
      como: mint.como,
      ...decision,
    } satisfies typeof reprintDecisions.$inferInsert;
  });
}
