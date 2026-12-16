import {
  classes as classAliases,
  members as memberAliases,
  seasonShortCode,
  units,
} from "@apollo/cosmo/search";
import { type RangeFilter, rangeKey } from "@apollo/trades/range";

/**
 * Every value a search term can name, in the indexer's casing.
 */
export type SearchVocabulary = {
  members: readonly string[];
  seasons: readonly string[];
  classes: readonly string[];
  collectionNos: readonly string[];
};

/**
 * What a search narrows a set of objekts to: nothing for a blank query, the collections any of
 * its ranges covers, or no objekt at all.
 * `unknown` holds the terms that name nothing, and is empty when every term is known but no
 * collection can satisfy them together.
 */
export type SearchMatch =
  | { kind: "all" }
  | { kind: "ranges"; ranges: RangeFilter[] }
  | { kind: "none"; unknown: string[] };

// in the order a prefix or a misspelling that fits several columns is read
const nameColumns = ["member", "season", "class"] as const;
const columns = [...nameColumns, "collectionNo"] as const;

type NameColumn = (typeof nameColumns)[number];
type Column = (typeof columns)[number];

type Term =
  | { kind: "column"; column: Column; values: readonly string[] }
  | {
      kind: "shortCode";
      season: readonly string[];
      collectionNo: readonly string[];
    };

type Lexicon = {
  // folded terms, some of several words, and the values each names
  exact: Record<Column, Map<string, Set<string>>>;
  // the one-word names of each column, folded, beside their values
  names: Record<NameColumn, [folded: string, values: Set<string>][]>;
  // each season's folded short code letters, such as "aa" for Atom02
  seasonCodes: Map<string, Set<string>>;
  // the most words one exact term spans
  maxWords: number;
};

const MIN_PREFIX_LENGTH = 2;
const MIN_TYPO_LENGTH = 4;

/**
 * Read a free-text search such as "oec aa101" as ranges of collections.
 *
 * Each term names values of one column: a member (by name, alias or unit), a season, a class,
 * a collection number with or without its letter, or a short code naming a season and a number
 * together.
 * Terms of one column are OR'd, columns are AND'd, and each short code makes its own range,
 * narrowed by the other terms.
 * A term that isn't an exact name is read as a prefix, then as a name one typing mistake away.
 */
export function parseObjektSearch(
  query: string,
  vocabulary: SearchVocabulary,
): SearchMatch {
  const words = fold(query)
    .split(/[\s,]+/)
    .filter((word) => word !== "");
  if (words.length === 0) return { kind: "all" };

  const { terms, unknown } = readTerms(buildLexicon(vocabulary), words);
  if (unknown.length > 0) return { kind: "none", unknown };

  const ranges = toRanges(terms);
  return ranges.length > 0
    ? { kind: "ranges", ranges }
    : { kind: "none", unknown: [] };
}

/**
 * Lowercase without diacritics, so "Möbius" and "mobius" compare equal.
 */
function fold(text: string) {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

function buildLexicon(vocabulary: SearchVocabulary): Lexicon {
  const exact: Lexicon["exact"] = {
    member: new Map(),
    season: new Map(),
    class: new Map(),
    collectionNo: new Map(),
  };
  const add = (column: Column, term: string, values: Iterable<string>) => {
    const named = exact[column].get(term) ?? new Set();
    for (const value of values) named.add(value);
    if (named.size > 0) exact[column].set(term, named);
  };

  for (const member of vocabulary.members)
    add("member", fold(member), [member]);
  for (const season of vocabulary.seasons)
    add("season", fold(season), [season]);
  for (const name of vocabulary.classes) add("class", fold(name), [name]);
  for (const number of vocabulary.collectionNos) {
    const folded = fold(number);
    add("collectionNo", folded, [number]);
    // "101" names 101Z and 101A alike
    const digits = /^\d+/.exec(folded)?.[0];
    if (digits !== undefined) add("collectionNo", digits, [number]);
  }

  // the names themselves, copied before any alias joins them
  const canonical = {
    member: new Map(exact.member),
    season: new Map(exact.season),
    class: new Map(exact.class),
  };

  /**
   * An alias names whichever of its values the vocabulary holds, and adds to a name spelled
   * the same, such as the AAA unit and the member "AAA".
   */
  const alias = (column: NameColumn, term: string, aliased: string[]) => {
    add(
      column,
      fold(term),
      aliased.flatMap((name) => [...(canonical[column].get(fold(name)) ?? [])]),
    );
  };
  for (const [term, aliased] of Object.entries(memberAliases)) {
    alias("member", term, aliased);
  }
  for (const unit of Object.values(units)) {
    for (const term of unit.units) alias("member", term, unit.members);
  }
  for (const [term, aliased] of Object.entries(classAliases)) {
    alias("class", term, aliased);
  }

  const seasonCodes: Lexicon["seasonCodes"] = new Map();
  for (const season of vocabulary.seasons) {
    const code = fold(seasonShortCode(season));
    seasonCodes.set(code, (seasonCodes.get(code) ?? new Set()).add(season));
  }

  return {
    exact,
    // one-word names only, so "id" isn't a prefix of every "id1 X id2" pairing
    names: {
      member: oneWordNames(canonical.member),
      season: oneWordNames(canonical.season),
      class: oneWordNames(canonical.class),
    },
    seasonCodes,
    maxWords: Math.max(
      1,
      ...columns.flatMap((column) =>
        [...exact[column].keys()].map((term) => term.split(" ").length),
      ),
    ),
  };
}

function oneWordNames(terms: Map<string, Set<string>>) {
  return [...terms].filter(([folded]) => !folded.includes(" "));
}

/**
 * Read the words left to right, taking the longest exact term each time, so "odd eye circle" is
 * one term and not three.
 */
function readTerms(lexicon: Lexicon, words: string[]) {
  const terms: Term[] = [];
  const unknown: string[] = [];

  let rest = words;
  while (rest.length > 0) {
    const exact = longestExactTerm(lexicon, rest);
    if (exact) {
      terms.push(exact.term);
      rest = rest.slice(exact.count);
      continue;
    }

    const [word = ""] = rest;
    const term =
      shortCodeTerm(lexicon, word) ??
      nameTerm(lexicon, word, MIN_PREFIX_LENGTH, (name) =>
        name.startsWith(word),
      ) ??
      nameTerm(lexicon, word, MIN_TYPO_LENGTH, (name) =>
        withinOneEdit(word, name),
      );
    if (term) terms.push(term);
    else unknown.push(word);
    rest = rest.slice(1);
  }

  return { terms, unknown };
}

function longestExactTerm(lexicon: Lexicon, words: string[]) {
  for (
    let count = Math.min(lexicon.maxWords, words.length);
    count > 0;
    count--
  ) {
    const phrase = words.slice(0, count).join(" ");
    for (const column of columns) {
      const values = lexicon.exact[column].get(phrase);
      if (values) {
        return {
          term: { kind: "column", column, values: [...values] } satisfies Term,
          count,
        };
      }
    }
  }
  return undefined;
}

/**
 * A short code such as "aa101" or "b201z": a season's letters, then a collection number.
 */
function shortCodeTerm(lexicon: Lexicon, word: string): Term | undefined {
  const [, letters = "", number = ""] =
    /^([a-z]+)(\d+[a-z]?)$/.exec(word) ?? [];
  const season = lexicon.seasonCodes.get(letters);
  const collectionNo = lexicon.exact.collectionNo.get(number);
  if (!season || !collectionNo) return undefined;

  return {
    kind: "shortCode",
    season: [...season],
    collectionNo: [...collectionNo],
  };
}

/**
 * The names `matches` accepts, from the first column that has any.
 */
function nameTerm(
  lexicon: Lexicon,
  word: string,
  minLength: number,
  matches: (name: string) => boolean,
): Term | undefined {
  if (word.length < minLength) return undefined;

  for (const column of nameColumns) {
    const values = lexicon.names[column].flatMap(([name, named]) =>
      matches(name) ? [...named] : [],
    );
    if (values.length > 0) return { kind: "column", column, values };
  }
  return undefined;
}

/**
 * Whether one insertion, deletion, substitution or swap of two neighbouring characters turns
 * `from` into `to`.
 */
function withinOneEdit(from: string, to: string) {
  let shared = 0;
  while (
    shared < from.length &&
    shared < to.length &&
    from[shared] === to[shared]
  ) {
    shared++;
  }
  const a = from.slice(shared);
  const b = to.slice(shared);

  return (
    a.slice(1) === b.slice(1) ||
    a.slice(1) === b ||
    a === b.slice(1) ||
    (a.length > 1 &&
      a[0] === b[1] &&
      a[1] === b[0] &&
      a.slice(2) === b.slice(2))
  );
}

function toRanges(terms: Term[]): RangeFilter[] {
  const named = {
    member: new Set<string>(),
    season: new Set<string>(),
    class: new Set<string>(),
    collectionNo: new Set<string>(),
  } satisfies Record<Column, Set<string>>;
  const shortCodes: Extract<Term, { kind: "shortCode" }>[] = [];
  for (const term of terms) {
    if (term.kind === "shortCode") shortCodes.push(term);
    else for (const value of term.values) named[term.column].add(value);
  }

  const range = (season: string[], collectionNo: string[]): RangeFilter => ({
    artist: [],
    member: [...named.member],
    collectionNo,
    season,
    class: [...named.class],
    on_offline: [],
  });
  if (shortCodes.length === 0) {
    return [range([...named.season], [...named.collectionNo])];
  }

  // a short code's season and number are a pair, so each keeps its own range
  const ranges = shortCodes.flatMap((code) => {
    const season = narrow(code.season, named.season);
    const collectionNo = narrow(code.collectionNo, named.collectionNo);
    return season.length > 0 && collectionNo.length > 0
      ? [range(season, collectionNo)]
      : [];
  });
  return [
    ...new Map(ranges.map((filter) => [rangeKey(filter), filter])).values(),
  ];
}

/**
 * The values both hold, or every value when nothing narrows them.
 */
function narrow(values: readonly string[], within: ReadonlySet<string>) {
  return within.size === 0
    ? [...values]
    : values.filter((value) => within.has(value));
}
