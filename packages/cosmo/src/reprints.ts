/**
 * When the Reprint Series (RS) went on sale: 2026-12-28 00:00 KST. No reprint is older.
 */
export const REPRINT_START = new Date("2026-12-27T15:00:00Z");

/**
 * The artists and seasons with an RS.
 */
export const REPRINT_ARTISTS = ["triples", "artms"];
export const REPRINT_SEASONS = ["Atom01", "Binary01", "Cream01", "Divine01", "Ever01"];

/**
 * Which of the two a copy of a collection is.
 */
export const objektVersions = ["original", "reprint"] as const;
export type ObjektVersion = (typeof objektVersions)[number];

/** Collection numbers, as inclusive ranges. */
type NumberRanges = readonly (readonly [from: number, to: number])[];

/**
 * The numbers of the Specials a grid grants, which are the only ones reprinted. tripleS' Atom01
 * numbered its second and third editions differently.
 */
const GRID_SPECIALS: NumberRanges = [[201, 206]];
const TRIPLES_ATOM01_GRID_SPECIALS: NumberRanges = [
  [201, 202],
  [216, 219],
];

/**
 * The numbers of the Doubles in the Reprint Series, as inclusive ranges, per artist and season.
 * Copied from MODHAUS' lineup at reprint.mod-haus.com on 2026-12-27, where a number is in for
 * every member who has it or for none.
 */
const REPRINTED_DOUBLES = new Map<string, NumberRanges>([
  [
    "artms Atom01",
    [
      [315, 317],
      [330, 336],
      [340, 344],
      [347, 350],
    ],
  ],
  [
    "artms Binary01",
    [
      [314, 321],
      [323, 326],
    ],
  ],
  [
    "artms Cream01",
    [
      [302, 307],
      [326, 328],
      [331, 332],
      [334, 341],
      [354, 359],
    ],
  ],
  [
    "artms Divine01",
    [
      [308, 310],
      [314, 316],
      [318, 318],
      [322, 324],
      [326, 329],
      [347, 347],
    ],
  ],
  [
    "artms Ever01",
    [
      [307, 309],
      [311, 314],
      [316, 318],
      [320, 325],
      [327, 336],
      [338, 340],
    ],
  ],
  [
    "triples Atom01",
    [
      [317, 319],
      [329, 329],
      [331, 333],
    ],
  ],
  [
    "triples Binary01",
    [
      [310, 310],
      [325, 326],
      [355, 357],
    ],
  ],
  [
    "triples Cream01",
    [
      [303, 307],
      [311, 313],
      [315, 317],
      [320, 323],
      [325, 332],
    ],
  ],
  [
    "triples Divine01",
    [
      [309, 309],
      [314, 316],
      [318, 321],
      [323, 327],
      [329, 329],
      [335, 335],
      [337, 337],
      [340, 341],
    ],
  ],
  [
    "triples Ever01",
    [
      [310, 310],
      [312, 315],
      [317, 321],
      [330, 336],
      [338, 341],
      [347, 349],
      [353, 354],
      [356, 357],
    ],
  ],
]);

const gridSpecials = (artist: string, season: string) =>
  artist === "triples" && season === "Atom01" ? TRIPLES_ATOM01_GRID_SPECIALS : GRID_SPECIALS;

/**
 * The Specials and Doubles hasReprint() allows in each artist's season, by collection number, for a
 * query to filter by. Every First and Premier there is allowed too, and only digital collections.
 */
export function reprintLineup() {
  const digital = (ranges: NumberRanges) =>
    ranges.flatMap(([from, to]) =>
      Array.from({ length: to - from + 1 }, (_, index) => `${from + index}Z`),
    );

  return REPRINT_ARTISTS.flatMap((artist) =>
    REPRINT_SEASONS.map((season) => ({
      artist,
      season,
      specials: digital(gridSpecials(artist, season)),
      doubles: digital(REPRINTED_DOUBLES.get(`${artist} ${season}`) ?? []),
    })),
  );
}

type ReprintCandidate = {
  // the artist's id lowercased, as the indexer stores it
  artist: string;
  season: string;
  class: string;
  collectionNo: string;
  onOffline: string;
};

/**
 * Whether a collection has a Reprint Series version: every digital First and Premier of the seasons
 * above, the Specials their grids grant, and the Doubles listed there.
 */
export function hasReprint({
  artist,
  season,
  class: className,
  collectionNo,
  onOffline,
}: ReprintCandidate) {
  const doubles = REPRINTED_DOUBLES.get(`${artist} ${season}`);
  if (doubles === undefined || onOffline !== "online") return false;

  const number = parseInt(collectionNo, 10);
  const isIn = (ranges: NumberRanges) =>
    ranges.some(([from, to]) => number >= from && number <= to);

  switch (className) {
    case "First":
    case "Premier":
      return true;
    case "Special":
      return isIn(gridSpecials(artist, season));
    case "Double":
      return isIn(doubles);
    default:
      return false;
  }
}
