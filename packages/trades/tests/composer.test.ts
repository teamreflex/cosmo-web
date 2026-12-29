import { describe, expect, test } from "bun:test";
import {
  addExactWant,
  type ArtistValues,
  type ComposerExactWant,
  type ComposerRange,
  rangeArtistUnused,
  setRangeArtists,
  splitTotals,
  stepPerTrade,
} from "../src/composer";

const values: ArtistValues = new Map([
  [
    "triples",
    {
      member: ["SeoYeon", "HyeRin", "JiWoo"],
      season: ["Atom01", "Binary01", "Cream01"],
      class: ["First", "Double", "Special"],
    },
  ],
  [
    "artms",
    {
      member: ["HeeJin", "HaSeul", "JinSoul"],
      season: ["Atom01", "Binary01"],
      class: ["First", "Special", "Premier"],
    },
  ],
]);

const row = (count: number) => ({ kind: "exact", count });

describe("splitTotals", () => {
  test.each([
    ["one of two in each trade", [2], 1, [1], 2],
    ["both at once", [2], 2, [2], 1],
    // 3 doesn't split into 2s, so each trade asks for less rather than more
    ["less than before when the total won't split", [3], 2, [1], 3],
    ["the same from each row", [4, 2], 3, [2, 1], 2],
    ["every row together when they share no split", [2, 1], 1, [2, 1], 1],
  ] satisfies [string, number[], number, number[], number][])(
    "%s",
    (_, totals, perTrade, counts, trades) => {
      expect(splitTotals(totals.map(row), perTrade)).toEqual({
        wants: counts.map(row),
        trades,
      });
    },
  );

  test("leaves a payment row as it is", () => {
    const pay = { kind: "payment" };
    expect(splitTotals([row(2), pay], 1).wants).toEqual([row(1), pay]);
  });
});

describe("stepPerTrade", () => {
  test("steps over amounts that don't split the total", () => {
    const four = splitTotals([row(4)], 2);
    expect(stepPerTrade(four, 1)).toEqual({ wants: [row(4)], trades: 1 });
    expect(stepPerTrade(four, -1)).toEqual({ wants: [row(1)], trades: 4 });
  });

  test("stops at one objekt a trade and at the whole total", () => {
    expect(stepPerTrade(splitTotals([row(2)], 1), -1)).toBeNull();
    expect(stepPerTrade(splitTotals([row(2)], 2), 1)).toBeNull();
  });
});

describe("addExactWant", () => {
  const row = (version: ComposerExactWant["version"], count = 1): ComposerExactWant => ({
    kind: "exact",
    slug: "atom01-jinsoul-316z",
    count,
    version,
  });

  test("raises the row that takes either version", () => {
    expect(addExactWant([row("reprint"), row(null)], "atom01-jinsoul-316z")).toEqual({
      wants: [row("reprint"), row(null, 2)],
      index: 1,
    });
  });

  test("adds a row beside one held to a version", () => {
    expect(addExactWant([row("reprint")], "atom01-jinsoul-316z")).toEqual({
      wants: [row("reprint"), { kind: "exact", slug: "atom01-jinsoul-316z", count: 1 }],
      index: 1,
    });
  });
});

describe("setRangeArtists", () => {
  test("picking an artist from any keeps every other column", () => {
    const filter: ComposerRange = {
      artist: [],
      season: ["Atom01"],
      class: ["First"],
    };
    expect(setRangeArtists(filter, ["tripleS"], values)).toEqual({
      ...filter,
      artist: ["triples"],
    });
  });

  test("removing an artist drops its members and what no remaining artist has", () => {
    const filter = {
      artist: ["triples", "artms"],
      member: ["SeoYeon", "JinSoul"],
      season: ["Atom01", "Cream01"],
      class: ["First", "Double", "Premier"],
      on_offline: ["online"],
    };
    expect(setRangeArtists(filter, ["artms"], values)).toEqual({
      artist: ["artms"],
      member: ["JinSoul"],
      season: ["Atom01"],
      class: ["First", "Premier"],
      on_offline: ["online"],
    });
  });

  test("a value no artist is known to have stays", () => {
    const filter: ComposerRange = {
      artist: ["triples", "artms"],
      season: ["Divine01", "Cream01"],
    };
    expect(setRangeArtists(filter, ["artms"], values)).toEqual({
      artist: ["artms"],
      season: ["Divine01"],
      member: [],
      class: [],
    });
  });

  test("going back to any keeps every value", () => {
    const filter = {
      artist: ["triples", "artms"],
      member: ["SeoYeon", "JinSoul"],
      season: ["Cream01"],
    };
    expect(setRangeArtists(filter, [], values)).toEqual({
      ...filter,
      artist: [],
    });
  });

  test("the same artists in any order or casing change nothing", () => {
    const filter = { artist: ["triples", "artms"], member: ["SeoYeon"] };
    expect(setRangeArtists(filter, ["ARTMS", "tripleS"], values)).toBe(filter);
  });
});

describe("rangeArtistUnused", () => {
  const rosters = new Map([...values].map(([artist, { member }]) => [artist, member]));

  test("an artist none of the members belong to is unused", () => {
    expect(rangeArtistUnused({ artist: ["triples", "artms"], member: ["JinSoul"] }, rosters)).toBe(
      true,
    );
  });

  test("a member of each artist uses them all, in any casing of the artist", () => {
    expect(
      rangeArtistUnused({ artist: ["tripleS", "ARTMS"], member: ["JinSoul", "SeoYeon"] }, rosters),
    ).toBe(false);
  });

  test("without members, or without artists, nothing is unused", () => {
    expect(rangeArtistUnused({ artist: ["triples", "artms"], member: [] }, rosters)).toBe(false);
    expect(rangeArtistUnused({ member: ["JinSoul"] }, rosters)).toBe(false);
  });
});
