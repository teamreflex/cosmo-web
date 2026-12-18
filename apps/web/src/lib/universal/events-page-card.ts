import type { EventTypeKey } from "@apollo/database/web/types";

/**
 * Bump whenever the card's look changes. It's part of the image URL, so
 * Discord and Cloudflare fetch the new design instead of a cached copy.
 */
export const EVENTS_PAGE_CARD_VERSION = 1;

/**
 * Image path for the events page's OpenGraph card.
 */
export function eventsPageCardPath() {
  return `/api/og/page/events?v=${EVENTS_PAGE_CARD_VERSION}`;
}

export type EventsPageCardRow = {
  name: string;
  /** The event's square image, falling back to its era's. */
  image: string | null;
  /** `#rrggbb` picked from the image, falling back to the era's. */
  color: string | null;
  /** kstDays() of its run. */
  dates: string;
  era: { name: string; image: string | null };
  seasons: string[];
  type: EventTypeKey;
};

export type EventsPageCard = {
  /** The first is the backdrop, as the events page's header draws its first event. */
  events: EventsPageCardRow[];
};
