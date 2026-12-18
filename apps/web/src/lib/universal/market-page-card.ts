/**
 * Bump whenever the card's look changes. It's part of the image URL, so
 * Discord and Cloudflare fetch the new design instead of a cached copy.
 */
export const MARKET_PAGE_CARD_VERSION = 1;

/**
 * Image path for the market's OpenGraph card.
 */
export function marketPageCardPath() {
  return `/api/og/page/market?v=${MARKET_PAGE_CARD_VERSION}`;
}

export type MarketPageCardObjekt = {
  member: string;
  /** objektCode() of its collection. */
  code: string;
  image: string | null;
};

export type MarketPageCard = {
  trades: {
    poster: string;
    /** Their share of positive feedback and how many rated them, "100% · 19". */
    rating: string;
    offers: MarketPageCardObjekt;
    asks: MarketPageCardObjekt;
  }[];
};
