import { contrast } from "./colour";
import { fitDisplay } from "./og-card";

/**
 * Bump whenever the card's look changes. It's part of the image URL, so
 * Discord and Cloudflare fetch the new design instead of a cached copy.
 */
export const OBJEKT_CARD_VERSION = 1;

/**
 * Image path for a collection's OpenGraph card, which its objekt link unfurls with.
 */
export function objektCardPath(slug: string) {
  return `/api/og/objekt/${encodeURIComponent(slug)}?v=${OBJEKT_CARD_VERSION}`;
}

/**
 * The back drawn behind the front: the collection's back image, or without one the platform's
 * recreation of it from these values.
 */
export type ObjektCardBack = {
  image: string | null;
  /** The artist's id, lowercase, as the indexer stores it. */
  artist: string;
  member: string;
  class: string;
  season: string;
};

export type ObjektCard = {
  /** As collectors write it, "SeoYeon A101Z". */
  name: string;
  /** What the name's label says, "name", "group" or "unit · SeoYeon and ShiOn". */
  nameLabel: string;
  artist: { name: string; logo: string | null };
  class: string;
  /** "1st" for a First or Motion collection in an edition. */
  edition: string | null;
  season: string;
  /** "Digital" or "Physical". */
  type: string;
  /** The count as the objekt dialog shows it, "1,288". */
  copies: string;
  copiesLabel: string;
  unobtainable: boolean;
  /** `#rrggbb`, the card's own background colour. */
  background: string;
  /** `#rrggbb` that all of the panel's text, rules and marks are drawn in (objektInk()). */
  ink: string;
  front: string | null;
  back: ObjektCardBack;
};

/**
 * Width of the panel's text column, which the name fits to.
 */
export const PANEL_WIDTH = 608;

/**
 * The colour the panel is printed in: the collection's own text colour, whatever its contrast, so
 * the card matches the objekt. Only a text colour that can't be read as one falls back to black or
 * white, whichever reads better on the card's background.
 */
export function objektInk(text: string | null, background: string) {
  if (text !== null) return text;
  return contrast("#000000", background) >= contrast("#ffffff", background)
    ? "#000000"
    : "#ffffff";
}

/**
 * The label over an objekt's name: a Unit objekt's members, as its name is their pairing ("unit ·
 * SeoYeon and ShiOn"), "group" when the member is the artist itself, otherwise "name".
 */
export function objektNameLabel(collection: {
  artist: string;
  member: string;
  members: string[];
  class: string;
}) {
  if (collection.class === "Unit") {
    const members = collection.members.filter(
      (member) => member !== collection.member,
    );
    return members.length === 0
      ? "unit"
      : `unit · ${new Intl.ListFormat("en").format(members)}`;
  }
  return collection.member.toLowerCase() === collection.artist
    ? "group"
    : "name";
}

/**
 * The label over the copy count, worded as the objekt dialog words it: a physical objekt only
 * counts once it's scanned.
 */
export function copiesLabel(copies: number, onOffline: "online" | "offline") {
  const noun = copies === 1 ? "copy" : "copies";
  return onOffline === "offline" ? `${noun} scanned` : noun;
}

/**
 * Display-face size of the name, as large as the design allows while it fits the panel on one
 * line.
 */
export function objektNameSize(name: string) {
  return fitDisplay(name, 66, PANEL_WIDTH);
}

/**
 * A season split into its word and its number, "Atom" and "01", which the card sets apart.
 */
export function seasonParts(season: string) {
  const number = /\d+$/.exec(season)?.[0] ?? "";
  return { word: season.slice(0, season.length - number.length), number };
}
