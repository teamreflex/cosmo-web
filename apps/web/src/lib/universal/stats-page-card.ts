import type { ValidArtist } from "@apollo/cosmo/types/common";
import { bodyWidth } from "./og-card";
import { WINDOW_CONTENT } from "./page-window";

/**
 * Bump whenever the card's look changes. It's part of the image URL, so
 * Discord and Cloudflare fetch the new design instead of a cached copy.
 */
export const STATS_PAGE_CARD_VERSION = 1;

/**
 * Image path for the stats page's OpenGraph card.
 */
export function statsPageCardPath() {
  return `/api/og/page/stats?v=${STATS_PAGE_CARD_VERSION}`;
}

export type StatsPageCard = {
  objekts: number;
  collections: number;
  /** Postgres' estimate of the transfer table's rows, which is close but not exact. */
  transfers: number;
  /** In the site's order, with how many collections each has. */
  artists: {
    id: ValidArtist;
    name: string;
    logo: string | null;
    collections: number;
  }[];
};

/**
 * A count in millions to one decimal place with a plus, "43.1M+". It rounds down, so the plus
 * holds for an estimate that is close but not exact.
 */
export function millionsLabel(count: number) {
  return `${(Math.floor(count / 100_000) / 10).toFixed(1)}M+`;
}

const FIGURE_GAP = 24;

/**
 * The three figures' cards in a row across the window, and the gap between them.
 */
export const FIGURE_CARD = {
  width: (WINDOW_CONTENT.width - 2 * FIGURE_GAP) / 3,
  gap: FIGURE_GAP,
  padding: 30,
  border: 2,
};

/**
 * Size of the three figures: the design's 64px, or as much smaller as lets the widest fit its
 * card on one line.
 */
export function figureSize(figures: string[]) {
  const room =
    FIGURE_CARD.width - 2 * FIGURE_CARD.padding - 2 * FIGURE_CARD.border;
  return Math.min(
    64,
    ...figures.map((figure) => Math.floor(room / bodyWidth(figure))),
  );
}

/**
 * The bar of collections by artist across the window, and each segment's insides.
 */
export const ARTIST_BAR = {
  width: WINDOW_CONTENT.width,
  gap: 6,
  padding: 14,
  border: 2,
  logo: 44,
  logoGap: 12,
  nameSize: 30,
};

/**
 * What an artist's segment of `width` has room for: its logo and name, its logo alone, or neither.
 */
export function segmentContent(width: number, name: string) {
  const room = width - 2 * ARTIST_BAR.padding - 2 * ARTIST_BAR.border;
  if (
    room >=
    ARTIST_BAR.logo + ARTIST_BAR.logoGap + bodyWidth(name) * ARTIST_BAR.nameSize
  ) {
    return "logo-name";
  }
  return room >= ARTIST_BAR.logo ? "logo" : "empty";
}
