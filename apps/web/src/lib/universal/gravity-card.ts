import type { CosmoGravityType } from "@apollo/cosmo/types/gravity";
import { bodyWidth, displayWidth, fitDisplay } from "./og-card";

/**
 * Bump whenever the card's look changes. It's part of the image URL, so
 * Discord and Cloudflare fetch the new design instead of a cached copy.
 */
export const GRAVITY_CARD_VERSION = 1;

/**
 * Image path for a gravity's OpenGraph card, of one round with `poll`.
 */
export function gravityCardPath(artist: string, id: number, poll?: number) {
  return `/api/og/gravity/${encodeURIComponent(artist)}/${id}?${new URLSearchParams(
    poll === undefined
      ? { v: String(GRAVITY_CARD_VERSION) }
      : { poll: String(poll), v: String(GRAVITY_CARD_VERSION) },
  )}`;
}

/**
 * What the card shows of a round: before its results are final, what is being decided; once they
 * are, the results, which never change.
 */
export type GravityCardState =
  | {
      kind: "candidates";
      /** Start and end in KST, split where the card breaks the line (kstRange()). */
      dates: [string, string];
      /** Titles in the round's candidate order. */
      candidates: string[];
    }
  | {
      kind: "results";
      voters: number;
      /** In the round's candidate order. */
      candidates: { title: string; como: number }[];
    };

export type GravityCard = {
  artist: { name: string; logo: string | null };
  type: CosmoGravityType;
  /** COSMO's square banner, which carries the gravity's title. */
  banner: string | null;
  /** The round shown, "Day 7 of 7", for a gravity with several. */
  round: string | null;
  state: GravityCardState;
};

/**
 * The site's badge colours for each gravity type.
 */
export const GRAVITY_TYPE_COLORS = {
  "event-gravity": { background: "#99f6e4", color: "#0f766e" },
  "grand-gravity": { background: "#f9a8d4", color: "#be185d" },
} satisfies Record<CosmoGravityType, { background: string; color: string }>;

/**
 * Whether a round's results are final, as the gravity page decides it: voting has ended and every
 * vote cast is revealed, which a round nobody voted in also is.
 */
export function resultsFinal(end: Date, now: Date, unrevealed: number) {
  return now >= end && unrevealed === 0;
}

/**
 * The pill naming a round among `count`: "Day 7 of 7" for a round titled by its day, and the
 * title with its place for any other, "Semifinal #2 · 6 of 7".
 */
export function roundLabel(title: string, position: number, count: number) {
  return title === `Day ${position}`
    ? `${title} of ${count}`
    : `${title} · ${position} of ${count}`;
}

/**
 * The card's left half, which the banner fills, and the band down the middle beside it.
 */
export const BANNER = { width: 616, height: 630 };
export const BAND_WIDTH = 28;

/**
 * How the banner fills the left half. Banners are near-square posters with their text set close
 * to the edges, so one that would lose more than a tenth to filling the half is drawn whole
 * instead, over a blurred copy of itself.
 */
export function bannerFit(width: number, height: number) {
  const ratio = width / height / (BANNER.width / BANNER.height);
  return Math.min(ratio, 1 / ratio) >= 0.9 ? "cover" : "contain";
}

/**
 * The text column right of the band, from 40px under the top to 30px over the bottom.
 */
export const COLUMN = { left: 684, top: 40, width: 476, height: 560 };

/**
 * Heights of the column's fixed blocks, each with the margin above it.
 */
const HEADER_HEIGHT = 52;
const ROUND_HEIGHT = 16 + 40;
const DATES_HEIGHT = 28 + 2 * 36;
const COUNT_HEIGHT = 36 + 36;
const TOTAL_HEIGHT = 26 + 64;
const VOTERS_HEIGHT = 8 + 36;

/**
 * The candidate list's margin above it, and its rows' type and padding.
 */
export const LIST = { top: 10, size: 38, lineHeight: 46, padding: 10 };

/**
 * The results key's margin above it, its rows' type, swatch and gaps, and the share's size.
 */
export const KEY = {
  top: 18,
  size: 30,
  lineHeight: 36,
  swatch: 20,
  gap: 14,
  shareSize: 32,
};

/**
 * Most rows the candidate list draws, counting the "+N more" row.
 */
const LIST_CAP = 4;

/**
 * Most rows the results key draws, counting the "N others" row.
 */
const KEY_CAP = 6;

/**
 * `text` set in the body face at `size` in `width`, broken into at most two lines at spaces. The
 * card breaks lines itself, as the renderer would otherwise also break after a hyphen and split
 * "S13-LOVElution". The last line takes the rest, and the renderer cuts it short if it overflows.
 */
export function nameLines(text: string, size: number, width: number) {
  const lines: string[] = [];
  for (const word of text.split(" ").filter(Boolean)) {
    const last = lines.at(-1);
    if (
      last !== undefined &&
      (lines.length === 2 || bodyWidth(`${last} ${word}`) * size <= width)
    ) {
      lines[lines.length - 1] = `${last} ${word}`;
    } else {
      lines.push(word);
    }
  }
  return lines;
}

/**
 * How many rows to draw before one row stands for the rest: every row when there are at most
 * `cap` and they fit, otherwise as many as fit beside that tail row, at least one. The tail row
 * stands for at least two, as one row in its place would say less in the same room. `height` is
 * the rows' height with the first `shown` drawn and the tail row or not.
 */
function shownRows(
  count: number,
  cap: number,
  budget: number,
  height: (shown: number, tail: boolean) => number,
) {
  if (count <= cap && height(count, false) <= budget) return count;
  let shown = Math.min(cap - 1, count - 2);
  while (shown > 1 && height(shown, true) > budget) shown--;
  return Math.max(shown, 1);
}

/**
 * The candidate list before the results: the candidates in their order, and how many fold into
 * "+N more" so the list keeps to four rows and to the column.
 */
export function candidateList(candidates: string[], round: boolean) {
  const lines = candidates.map((title) =>
    nameLines(title, LIST.size, COLUMN.width),
  );
  const row = (count: number) => 1 + 2 * LIST.padding + count * LIST.lineHeight;
  const shown = shownRows(
    candidates.length,
    LIST_CAP,
    COLUMN.height -
      HEADER_HEIGHT -
      (round ? ROUND_HEIGHT : 0) -
      DATES_HEIGHT -
      COUNT_HEIGHT -
      LIST.top,
    (count, tail) =>
      lines.slice(0, count).reduce((sum, name) => sum + row(name.length), 0) +
      (tail ? row(1) : 0),
  );
  return {
    rows: candidates
      .slice(0, shown)
      .map((title, index) => lines[index] ?? [title]),
    more: candidates.length - shown,
  };
}

/**
 * A share of the round's COMO as the gravity page prints it, to one decimal place. A round
 * without COMO gives every candidate 0.0%.
 */
export function shareLabel(como: number, total: number) {
  return `${(total > 0 ? (como / total) * 100 : 0).toFixed(1)}%`;
}

/**
 * Colours of the key's swatches and the bar's segments, by rank.
 */
const SWATCHES = [
  "#f5b841",
  "#c1c8d6",
  "#d68c5c",
  "#a78bfa",
  "#5eead4",
  "#f472b6",
];

/**
 * Swatch and segment colour of the "N others" row.
 */
export const OTHERS_SWATCH = "#5b5d66";

/**
 * The results key: candidates ranked by COMO as the gravity page ranks them, most first and
 * equal amounts by title, with as many rows as keep to six and to the column and the rest folded
 * into one "N others" row.
 */
export function resultKey(
  candidates: { title: string; como: number }[],
  round: boolean,
) {
  const total = candidates.reduce((sum, candidate) => sum + candidate.como, 0);
  const ranked = candidates.toSorted(
    (a, b) => b.como - a.como || a.title.localeCompare(b.title),
  );
  // a name has the row's room left of its share
  const lines = ranked.map((candidate) =>
    nameLines(
      candidate.title,
      KEY.size,
      COLUMN.width -
        KEY.swatch -
        2 * KEY.gap -
        displayWidth(shareLabel(candidate.como, total)) * KEY.shareSize,
    ),
  );
  const padding = (rows: number) => (rows > 4 ? 6 : 10);
  const row = (count: number, rows: number) =>
    1 + 2 * padding(rows) + count * KEY.lineHeight;
  const shown = shownRows(
    ranked.length,
    KEY_CAP,
    COLUMN.height -
      HEADER_HEIGHT -
      (round ? ROUND_HEIGHT : 0) -
      TOTAL_HEIGHT -
      VOTERS_HEIGHT -
      KEY.top,
    (count, tail) => {
      const rows = count + (tail ? 1 : 0);
      return (
        lines
          .slice(0, count)
          .reduce((sum, name) => sum + row(name.length, rows), 0) +
        (tail ? row(1, rows) : 0)
      );
    },
  );
  const folded = ranked.slice(shown);
  return {
    total,
    rows: ranked.slice(0, shown).map((candidate, index) => ({
      ...candidate,
      lines: lines[index] ?? [candidate.title],
      // without COMO the bar is plain, so there is no segment for a swatch to match
      color: total > 0 ? (SWATCHES[index] ?? OTHERS_SWATCH) : OTHERS_SWATCH,
    })),
    others:
      folded.length === 0
        ? null
        : {
            count: folded.length,
            como: folded.reduce((sum, candidate) => sum + candidate.como, 0),
          },
    padding: padding(shown + (folded.length > 0 ? 1 : 0)),
  };
}

/**
 * Gap between the bar's segments.
 */
export const BAR_GAP = 4;

/**
 * Heights of the bar's segments down the card's full height, one per value in order, in
 * proportion to it and with a gap between each two drawn. A value too small for a 2px segment
 * draws none, so a 0% candidate leaves no empty gap, and the heights are rounded so they and the
 * gaps fill the height exactly.
 */
export function barSegments(values: number[], height: number) {
  const total = values.reduce((sum, value) => sum + value, 0);
  const drawn = values.map(
    (value) => total > 0 && (value / total) * height >= 2,
  );
  const drawnTotal = values.reduce(
    (sum, value, index) => (drawn[index] ? sum + value : sum),
    0,
  );
  const room = height - BAR_GAP * (drawn.filter(Boolean).length - 1);
  let before = 0;
  return values.map((value, index) => {
    if (!drawn[index]) return 0;
    const start = Math.round((room * before) / drawnTotal);
    before += value;
    return Math.round((room * before) / drawnTotal) - start;
  });
}

/**
 * Display-face size of the total COMO, as large as the design allows while it and its "COMO"
 * label fit the column on one line.
 */
export function totalSize(total: string) {
  return fitDisplay(total, 64, COLUMN.width - 12 - bodyWidth("COMO") * 30);
}
