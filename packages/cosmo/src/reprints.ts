/**
 * The numbers of the Doubles in the Reprint Series, as inclusive ranges, per artist and season.
 * Copied from MODHAUS' lineup at reprint.mod-haus.com on 2026-12-27, where a number is in for
 * every member who has it or for none.
 */
const REPRINTED_DOUBLES = new Map<string, readonly (readonly [from: number, to: number])[]>([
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

type ReprintCandidate = {
  // the artist's id lowercased, as the indexer stores it
  artist: string;
  season: string;
  class: string;
  collectionNo: string;
  onOffline: "online" | "offline";
};

/**
 * Whether a collection has a Reprint Series version: every digital First and Special of the
 * seasons above, and the Doubles listed there.
 */
export function hasReprint({
  artist,
  season,
  class: className,
  collectionNo,
  onOffline,
}: ReprintCandidate) {
  const doubles = REPRINTED_DOUBLES.get(`${artist} ${season}`);
  if (doubles === undefined || onOffline === "offline") return false;

  switch (className) {
    case "First":
    case "Special":
      return true;
    case "Double": {
      const number = parseInt(collectionNo, 10);
      return doubles.some(([from, to]) => number >= from && number <= to);
    }
    default:
      return false;
  }
}
