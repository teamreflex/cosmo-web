import { seasonShortCode } from "@apollo/cosmo/search";

/**
 * Pages import the card size from this module, so nothing at its top level runs code.
 * A table built with `new Map()` or a formatter made up front would ship in the browser bundle
 * unused.
 */

/**
 * Size of every OpenGraph card, the 1.91:1 that Discord, X and iMessage unfurl at.
 */
export const OG_CARD_WIDTH = 1200;
export const OG_CARD_HEIGHT = 630;

/**
 * The same size as a page's `embed.thumbnailDimensions`.
 */
export const OG_CARD_SIZE = { width: OG_CARD_WIDTH, height: OG_CARD_HEIGHT };

/**
 * Family names the cards' fonts are registered under in the renderer.
 */
export const OG_CARD_FONTS = {
  display: "Halvar Breit",
  body: "DM Sans",
  mono: "JetBrains Mono",
  /** The face printed on objekts, which a recreated back is set in. */
  objekt: "Helvetica Neue",
};

/**
 * A date and time as the site shows them to a viewer in Seoul, "Nov 27, 2026, 12:34 PM": the
 * event page header's format, fixed to English.
 */
export function kstDate(date: Date) {
  return date.toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Seoul",
  });
}

/**
 * A run from `start` to `end` in Seoul's time, split where a card may break it: "Nov 27, 2026,
 * 12:34 PM ~" and "Nov 27, 2026, 2:34 PM KST", with "KST" once after the last time.
 */
export function kstRange(start: Date, end: Date): [string, string] {
  return [`${kstDate(start)} ~`, `${kstDate(end)} KST`];
}

/**
 * The days a run spans in Seoul, as a page's list names them: "Apr 22 – Apr 26, 2026", with both
 * years once it crosses into a new one, and one date for a run within a day.
 */
export function kstDays(start: Date, end: Date) {
  const format = (date: Date, parts: Intl.DateTimeFormatOptions) =>
    date.toLocaleDateString("en-US", { ...parts, timeZone: "Asia/Seoul" });
  const first = format(start, { dateStyle: "medium" });
  const last = format(end, { dateStyle: "medium" });
  if (first === last) return last;
  return format(start, { year: "numeric" }) === format(end, { year: "numeric" })
    ? `${format(start, { month: "short", day: "numeric" })} – ${last}`
    : `${first} – ${last}`;
}

/**
 * Lengths of a bar's segments along `length`, one per value in order, in proportion to it and
 * with `gap` between each two drawn. A value too small for a 2px segment draws none, so a 0% share
 * leaves no empty gap, and the lengths are rounded so they and the gaps fill `length` exactly.
 */
export function barSegments(values: number[], length: number, gap: number) {
  const total = values.reduce((sum, value) => sum + value, 0);
  const drawn = values.map((value) => total > 0 && (value / total) * length >= 2);
  const drawnTotal = values.reduce((sum, value, index) => (drawn[index] ? sum + value : sum), 0);
  const room = length - gap * (drawn.filter(Boolean).length - 1);
  let before = 0;
  return values.map((value, index) => {
    if (!drawn[index]) return 0;
    const start = Math.round((room * before) / drawnTotal);
    before += value;
    return Math.round((room * before) / drawnTotal) - start;
  });
}

/**
 * Height over width of an objekt's front image.
 */
export const OBJEKT_ASPECT = 8.5 / 5.5;

/**
 * Corner radius of an objekt's front image, as a share of its width.
 */
export const OBJEKT_RADIUS = 0.0545;

/**
 * An objekt as collectors name it, its member then its collection (objektCode()): "SeoYeon BB349Z".
 */
export function objektCardName(objekt: {
  artist: string;
  member: string;
  season: string;
  collectionNo: string;
}) {
  return `${objekt.member} ${objektCode(objekt)}`;
}

/**
 * A collection as collectors name it after the member.
 * tripleS and ARTMS seasons shorten to their first letter once per season number, joined to the
 * number: "BB349Z".
 * idntt seasons are written in full: "Winter26 201A".
 */
export function objektCode(objekt: { artist: string; season: string; collectionNo: string }) {
  return objekt.artist === "idntt"
    ? `${objekt.season} ${objekt.collectionNo}`
    : `${seasonShortCode(objekt.season)}${objekt.collectionNo}`;
}

/**
 * Advance widths of Halvar Breit Bold, the display face, in thousandths of an em: its capitals,
 * digits, the space and the symbols card text uses. ⟡ and ↀ are drawn by the Noto fallbacks. A
 * sum of advances leaves out kerning, which tightens this face's pairs, so it errs a little wide.
 */
const DISPLAY_ADVANCES = {
  A: 770,
  B: 785,
  C: 874,
  D: 826,
  E: 723,
  F: 704,
  G: 879,
  H: 819,
  I: 299,
  J: 749,
  K: 813,
  L: 687,
  M: 1029,
  N: 819,
  O: 877,
  P: 787,
  Q: 877,
  R: 806,
  S: 771,
  T: 691,
  U: 793,
  V: 770,
  W: 1175,
  X: 819,
  Y: 726,
  Z: 696,
  "0": 817,
  "1": 519,
  "2": 755,
  "3": 790,
  "4": 898,
  "5": 801,
  "6": 786,
  "7": 757,
  "8": 853,
  "9": 786,
  " ": 400,
  "<": 816,
  ">": 816,
  "&": 915,
  "'": 334,
  "’": 334,
  "-": 442,
  "–": 564,
  ".": 334,
  ",": 334,
  "!": 352,
  "?": 632,
  ":": 374,
  "/": 703,
  "+": 816,
  "(": 466,
  ")": 466,
  "#": 844,
  "%": 970,
  "@": 1030,
  "·": 334,
  "∞": 1033,
  "⟡": 802,
  ↀ: 1137,
};

/**
 * Advance of anything missing from a table, as wide as a CJK character.
 */
const DEFAULT_ADVANCE = 1000;

/**
 * Advance of `glyph` in ems, by a table in thousandths of an em.
 */
function advance(table: Record<string, number>, glyph: string) {
  return (table[glyph] ?? DEFAULT_ADVANCE) / 1000;
}

export function graphemes(text: string) {
  return Array.from(
    new Intl.Segmenter("en", { granularity: "grapheme" }).segment(text),
    (part) => part.segment,
  );
}

/**
 * Width in ems of text set in the display face in capitals, with `tracking` ems added after
 * each glyph. Accented letters measure as their base letter.
 */
export function displayWidth(text: string, tracking = 0) {
  return graphemes(text.toUpperCase().normalize("NFD").replace(/\p{M}/gu, "")).reduce(
    (sum, glyph) => sum + advance(DISPLAY_ADVANCES, glyph) + tracking,
    0,
  );
}

/**
 * Largest display-face size up to `max` at which `text` fits `width` pixels on one line.
 */
export function fitDisplay(text: string, max: number, width: number) {
  return Math.min(max, Math.floor(width / displayWidth(text)));
}

/**
 * Advance widths of DM Sans Bold, the body face, in thousandths of an em: its letters, digits,
 * the space and the symbols card text uses. Lighter weights are narrower, so it errs wide for
 * them, and anything missing measures as DEFAULT_ADVANCE.
 */
const BODY_ADVANCES = {
  a: 596,
  b: 652,
  c: 613,
  d: 650,
  e: 601,
  f: 394,
  g: 596,
  h: 630,
  i: 279,
  j: 279,
  k: 579,
  l: 273,
  m: 934,
  n: 625,
  o: 615,
  p: 652,
  q: 650,
  r: 432,
  s: 541,
  t: 452,
  u: 625,
  v: 586,
  w: 849,
  x: 571,
  y: 607,
  z: 512,
  A: 712,
  B: 645,
  C: 732,
  D: 687,
  E: 591,
  F: 565,
  G: 785,
  H: 724,
  I: 283,
  J: 553,
  K: 664,
  L: 567,
  M: 875,
  N: 740,
  O: 758,
  P: 623,
  Q: 758,
  R: 640,
  S: 614,
  T: 603,
  U: 684,
  V: 710,
  W: 1023,
  X: 674,
  Y: 640,
  Z: 597,
  "0": 678,
  "1": 401,
  "2": 595,
  "3": 618,
  "4": 660,
  "5": 623,
  "6": 635,
  "7": 544,
  "8": 633,
  "9": 636,
  " ": 240,
  $: 614,
  ".": 270,
  ",": 264,
  ":": 271,
  "+": 579,
  "·": 270,
  "#": 826,
  "@": 1028,
  _: 698,
  "-": 574,
  "/": 320,
  "'": 205,
  "&": 791,
  "(": 409,
  ")": 409,
  "%": 945,
  "×": 579,
  "¥": 655,
  "€": 784,
  "£": 635,
};

/**
 * Width in ems of text set in the body face, as it reads.
 */
export function bodyWidth(text: string) {
  return graphemes(text).reduce((sum, glyph) => sum + advance(BODY_ADVANCES, glyph), 0);
}
