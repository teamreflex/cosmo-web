import { fromHsl, luminance, mix, toHsl } from "./colour";
import { displayWidth, graphemes, kstDate, kstRange } from "./og-card";

/**
 * Bump whenever the card's look changes. It's part of the image URL, so
 * Discord and Cloudflare fetch the new design instead of a cached copy.
 */
export const EVENT_CARD_VERSION = 1;

/**
 * Most objekts a card shows.
 */
export const EVENT_CARD_MAX_OBJEKTS = 3;

/**
 * Image path for an event's OpenGraph card.
 */
export function eventCardPath(slug: string) {
  return `/api/og/event/${encodeURIComponent(slug)}?v=${EVENT_CARD_VERSION}`;
}

export type EventCard = {
  name: string;
  artist: { name: string; logo: string | null };
  /** Event type label, such as "Shop". */
  type: string;
  /** Start and end in KST, null for an event without a start. */
  dates: string | null;
  seasons: string[];
  /** The event's square image, falling back to its era's. */
  image: string | null;
  /** `#rrggbb` picked from the image, falling back to the era's. */
  color: string;
  era: { name: string; image: string | null };
  /** Front images of the objekts shown. */
  objekts: string[];
  objektCount: number;
};

/**
 * An event's run as the event page shows it to a viewer in Seoul, with "KST"
 * after the last time on the line.
 */
export function eventDates(start: Date, end: Date | null) {
  return end === null
    ? `${kstDate(start)} KST ~ Present`
    : kstRange(start, end).join(" ");
}

/**
 * Whether two names read the same once case, spaces and symbols are ignored,
 * as an album event named after its era does.
 */
export function sameName(a: string, b: string) {
  const key = (name: string) =>
    name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return key(a) === key(b);
}

export const NAME_TRACKING = -0.005;
export const NAME_LINE_HEIGHT = 0.95;
export const NAME_WIDTH = 804;
const NAME_MAX_LINES = 3;

/**
 * Largest name size by length in characters, so short names land big and long ones stay
 * within three lines without shrinking further than they must.
 */
const NAME_SIZES = [
  { upTo: 8, size: 96 },
  { upTo: 12, size: 84 },
  { upTo: 18, size: 68 },
  { upTo: 26, size: 56 },
  { upTo: 36, size: 48 },
  { upTo: Infinity, size: 44 },
];
const NAME_MIN_SIZE = 24;

/**
 * Lines a name wraps to at `size`, breaking between words as the renderer does.
 */
export function nameLines(name: string, size: number) {
  const space = displayWidth(" ", NAME_TRACKING);
  let lines = 0;
  let line = Infinity;
  for (const word of name.split(/\s+/).filter(Boolean)) {
    const width = displayWidth(word, NAME_TRACKING) * size;
    if (line + space * size + width > NAME_WIDTH) {
      lines++;
      line = width;
    } else {
      line += space * size + width;
    }
  }
  return lines;
}

/**
 * Font size for an event's name: the largest its length allows that keeps it within three
 * lines with no word wider than the column.
 */
export function nameSize(name: string) {
  const words = name.split(/\s+/);
  let size =
    NAME_SIZES.find((step) => graphemes(name).length <= step.upTo)?.size ??
    NAME_MIN_SIZE;
  while (
    size > NAME_MIN_SIZE &&
    (nameLines(name, size) > NAME_MAX_LINES ||
      words.some(
        (word) => displayWidth(word, NAME_TRACKING) * size > NAME_WIDTH,
      ))
  ) {
    size -= 2;
  }
  return size;
}

/**
 * Era name size in the panel's 236px column, stepping down for long names, and for a long word
 * at DM Sans Bold's average of 0.55em a character.
 */
export function eraNameSize(name: string) {
  const longest = Math.max(
    ...name.split(/\s+/).map((word) => graphemes(word).length),
  );
  return Math.min(
    graphemes(name).length > 24 ? 24 : 26,
    Math.floor(236 / (0.55 * longest)),
  );
}

/**
 * Width of each objekt in the row under the name: fewer objekts are drawn larger.
 */
export function objektWidth(count: number) {
  return count >= 3 ? 252 : count === 2 ? 300 : 330;
}

/**
 * Luminance over which white text stops reading on the backdrop.
 */
const LIGHT = 0.15;

/**
 * Luminance a colour over `LIGHT` is deepened to.
 */
const DEEP = 0.07;

/**
 * Colours for the card's backdrop and era panel. The backdrop is the events
 * page's header: a gradient of `tone` under the blurred image. A colour too
 * light for white text is deepened to `tone` in HSL, keeping its hue and
 * capping saturation at 40%, and the blurred image is veiled with `tone` at
 * `veil` opacity, just enough to bring the backdrop back under `LIGHT`. A dark
 * colour is its own tone with no veil. The panel keeps the colour itself, with
 * `ink` for its text.
 */
export function cardPalette(color: string) {
  const tone = deepen(color);
  let steps = 0;
  while (
    steps < 50 &&
    luminance(mix(mix(tone, color, 0.5), tone, steps / 50)) > LIGHT
  ) {
    steps++;
  }
  return { tone, veil: steps / 50, ink: inkOn(color) };
}

function deepen(color: string) {
  if (luminance(color) <= LIGHT) return color;
  const [hue, saturation, lightness] = toHsl(color);
  let deep = color;
  for (
    let step = 0;
    step * 0.01 < lightness && luminance(deep) > DEEP;
    step++
  ) {
    deep = fromHsl(hue, Math.min(saturation, 0.4), lightness - step * 0.01);
  }
  return deep;
}

/**
 * White or the card's dark ground, whichever contrasts more with `color`.
 */
function inkOn(color: string) {
  const light = luminance(color) + 0.05;
  // 0.0575 is the luminance of #141519 plus the same 0.05
  return 1.05 / light >= light / 0.0575 ? "#ffffff" : "#141519";
}
