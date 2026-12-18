/**
 * Bump whenever the card's look changes. It's part of the image URL, so
 * Discord and Cloudflare fetch the new design instead of a cached copy.
 */
export const HOME_PAGE_CARD_VERSION = 1;

/**
 * How many of the newest collections the card shows.
 */
export const HOME_PAGE_CARD_OBJEKTS = 5;

/**
 * Image path for the objekt index's OpenGraph card.
 */
export function homePageCardPath() {
  return `/api/og/page/home?v=${HOME_PAGE_CARD_VERSION}`;
}

export type HomePageCard = {
  /** In the site's order. */
  artists: { name: string; logo: string | null }[];
  /** Every collection, as the index counts them unfiltered. */
  total: number;
  /** Front images of the newest collections, newest first. */
  objekts: string[];
};
