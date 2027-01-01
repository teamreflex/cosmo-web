import type { ObjektVersion } from "@apollo/cosmo/reprints";
import { MAX_PER_ROW, MAX_TOTAL_WANTED, MAX_WANT_ROWS } from "./caps";
import type { rangeColumns } from "./range";

type RangeColumn = (typeof rangeColumns)[number];

/**
 * A range row's columns as the composer edits them. A missing or empty
 * column matches any value.
 */
export type ComposerRange = Partial<Record<RangeColumn, readonly string[]>>;

export type ComposerExactWant = {
  kind: "exact";
  slug: string;
  count: number;
  version?: ObjektVersion | null | undefined;
};

/**
 * The least the composer's reducers need from a want row. A payment row
 * has no count and asks for no objekts.
 */
type CountedWant = { kind: string; count?: number };

export function totalWanted(wants: readonly CountedWant[]) {
  return wants.reduce((sum, want) => sum + (want.count ?? 0), 0);
}

/**
 * Whether one more row fits: under the row cap and the total cap, since a
 * new row asks for at least one objekt.
 */
export function canAddWant(wants: readonly CountedWant[]) {
  return wants.length < MAX_WANT_ROWS && totalWanted(wants) < MAX_TOTAL_WANTED;
}

/**
 * The rows after adding an exact want, and which row changed: null when
 * nothing fit under the caps.
 */
export type AddedExactWant<TWant> = {
  wants: (TWant | ComposerExactWant)[];
  index: number | null;
};

/**
 * Adds an exact row for the collection, taking either version, or raises the
 * count of the row that already asks for that, within the caps. A row held
 * to one version is left alone, so the collection can be asked for again in
 * the other.
 */
export function addExactWant<TWant extends CountedWant>(
  wants: readonly (TWant | ComposerExactWant)[],
  slug: string,
): AddedExactWant<TWant> {
  const index = wants.findIndex(
    (want) =>
      want.kind === "exact" &&
      "slug" in want &&
      want.slug === slug &&
      (want.version ?? null) === null,
  );

  if (index === -1) {
    return canAddWant(wants)
      ? {
          wants: [...wants, { kind: "exact", slug, count: 1 }],
          index: wants.length,
        }
      : { wants: [...wants], index: null };
  }

  const count = stepCount(wants, index, 1);
  return {
    wants: wants.map((want, i) => (i === index ? { ...want, count } : want)),
    index: count === wants[index]?.count ? null : index,
  };
}

/**
 * The row's count after stepping it by `delta`, kept between one and the
 * per-row cap and within what the listing's total has room for.
 */
export function stepCount(wants: readonly CountedWant[], index: number, delta: number) {
  const current = wants[index]?.count ?? 1;
  const room = MAX_TOTAL_WANTED - totalWanted(wants);
  return Math.max(1, Math.min(current + delta, MAX_PER_ROW, current + room));
}

/**
 * Whether stepping the row by `delta` would change it, for disabling the
 * stepper's buttons.
 */
export function canStep(wants: readonly CountedWant[], index: number, delta: number) {
  return stepCount(wants, index, delta) !== wants[index]?.count;
}

/**
 * An option's rows with what each trade asks for (`count`), and how many trades fill the option,
 * so a row takes its count times `trades` in all.
 */
export type SplitOption<TWant> = { wants: TWant[]; trades: number };

function withCounts<TWant extends CountedWant>(
  wants: readonly TWant[],
  count: (count: number) => number,
) {
  return wants.map((want) =>
    want.count === undefined ? want : { ...want, count: count(want.count) },
  );
}

/**
 * The option's rows with what each takes across all of its trades as its count, which the composer
 * steps.
 */
export function optionTotals<TWant extends CountedWant>({ wants, trades }: SplitOption<TWant>) {
  return withCounts(wants, (count) => count * trades);
}

// the other way round: rows holding their totals, split into `trades` trades
function splitInto<TWant extends CountedWant>(
  totals: readonly TWant[],
  trades: number,
): SplitOption<TWant> {
  return { wants: withCounts(totals, (count) => count / trades), trades };
}

// every number of trades that splits each row's total evenly, fewest first
function tradeSplits(totals: readonly CountedWant[]) {
  const counts = totals.flatMap(({ count }) => count ?? []);
  return Array.from({ length: Math.min(...counts, MAX_PER_ROW) }, (_, index) => index + 1).filter(
    (trades) => counts.every((count) => count % trades === 0),
  );
}

/**
 * Splits rows holding their totals into trades of `perTrade` objekts, or the closest amount under
 * it that splits every row evenly. Totals that don't split that far take as many trades as they
 * can, which may ask for more.
 */
export function splitTotals<TWant extends CountedWant>(
  totals: readonly TWant[],
  perTrade: number,
): SplitOption<TWant> {
  const splits = tradeSplits(totals);
  const total = totalWanted(totals);
  const trades = splits.find((split) => total / split <= perTrade) ?? splits.at(-1) ?? 1;
  return splitInto(totals, trades);
}

/**
 * The option with each trade asking for the next amount up (`delta` 1) or down (-1) that splits its
 * totals evenly, or null when there is none.
 */
export function stepPerTrade<TWant extends CountedWant>(
  option: SplitOption<TWant>,
  delta: 1 | -1,
): SplitOption<TWant> | null {
  const totals = optionTotals(option);
  const splits = tradeSplits(totals);
  // fewer trades ask for more in each
  const trades = splits[splits.indexOf(option.trades) - delta];
  return trades === undefined ? null : splitInto(totals, trades);
}

type ArtistColumn = "member" | "season" | "class";

/**
 * Each artist's members, and the seasons and classes its collections use,
 * keyed lowercase as ranges store artists.
 */
export type ArtistValues = ReadonlyMap<string, Readonly<Record<ArtistColumn, readonly string[]>>>;

/**
 * Sets a range row's artists, or clears them for any artist. Adding one
 * keeps every other column, so the row only widens. Removing one drops the
 * members, seasons and classes it has that no remaining artist has, since
 * they could no longer match. Clearing them keeps every value, which then
 * narrows any artist.
 */
export function setRangeArtists<TRange extends ComposerRange>(
  filter: TRange,
  artists: readonly string[],
  values: ArtistValues,
): TRange {
  const next = [...new Set(artists.map(toStoredArtist))];
  const current = (filter.artist ?? []).map(toStoredArtist);
  if (next.length === current.length && next.every((artist) => current.includes(artist))) {
    return filter;
  }

  const removed = current.filter((artist) => !next.includes(artist));
  if (next.length === 0 || removed.length === 0) {
    return { ...filter, artist: next };
  }

  const held = (from: readonly string[], column: ArtistColumn) =>
    new Set(from.flatMap((artist) => values.get(artist)?.[column] ?? []));
  const prune = (column: ArtistColumn) => {
    const dropped = held(removed, column);
    const kept = held(next, column);
    return (filter[column] ?? []).filter((value) => kept.has(value) || !dropped.has(value));
  };
  return {
    ...filter,
    artist: next,
    member: prune("member"),
    season: prune("season"),
    class: prune("class"),
  };
}

/**
 * Whether a range names members but one of its artists has none of them,
 * so that artist adds nothing: columns are AND'd, and a member belongs to
 * one artist. `rosters` maps each artist, lowercase as a range stores it, to
 * its members.
 */
export function rangeArtistUnused(
  { artist = [], member = [] }: ComposerRange,
  rosters: ReadonlyMap<string, readonly string[]>,
) {
  return (
    member.length > 0 &&
    artist.some(
      (name) => !rosters.get(toStoredArtist(name))?.some((roster) => member.includes(roster)),
    )
  );
}

/**
 * Listings store artists lowercase, as the indexer does.
 */
export function toStoredArtist(artist: string) {
  return artist.toLowerCase();
}

type SummaryLabels = {
  artist: (artist: string) => string;
  onOffline: (value: string) => string;
};

/**
 * One range's narrowed columns in the order every surface names them:
 * season, artist, member, collection number, class, then on/offline, so
 * "Atom02 · ARTMS · First" reads the same in the composer, the feed and the
 * listing page. Empty columns are left out.
 */
export function rangeSummaryColumns(filter: ComposerRange, labels: SummaryLabels) {
  return [
    filter.season ?? [],
    (filter.artist ?? []).map(labels.artist),
    filter.member ?? [],
    filter.collectionNo ?? [],
    filter.class ?? [],
    (filter.on_offline ?? []).map(labels.onOffline),
  ].filter((values) => values.length > 0);
}

/**
 * A range row as the composer sums it up: its count, "5×", and each
 * range's narrowed values, "Atom02 · ARTMS · First", joined by the
 * translated `or`. Several values in one column read "Atom02 / Binary01".
 * A range with nothing narrowed yet is left out. A non-breaking space
 * before each "·" keeps it off the start of a wrapped line.
 */
export function wantSummaryParts(
  want: { count: number; ranges: readonly ComposerRange[] },
  labels: SummaryLabels & { or: string },
) {
  return {
    count: `${want.count}×`,
    label: want.ranges
      .map((filter) =>
        rangeSummaryColumns(filter, labels)
          .map((values) => values.join(" / "))
          .join(" · "),
      )
      .filter((label) => label.length > 0)
      .join(` ${labels.or} `),
  };
}
