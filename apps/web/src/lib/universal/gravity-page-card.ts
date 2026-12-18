import type { CosmoGravityType } from "@apollo/cosmo/types/gravity";

/**
 * Bump whenever the card's look changes. It's part of the image URL, so
 * Discord and Cloudflare fetch the new design instead of a cached copy.
 */
export const GRAVITY_PAGE_CARD_VERSION = 1;

/**
 * Image path for the gravity page's OpenGraph card.
 */
export function gravityPageCardPath() {
  return `/api/og/page/gravity?v=${GRAVITY_PAGE_CARD_VERSION}`;
}

export type GravityPageCard = {
  gravities: {
    title: string;
    /** COSMO's square banner. */
    banner: string | null;
    /** kstDays() of its run. */
    dates: string;
    type: CosmoGravityType;
    artistLogo: string | null;
  }[];
};
