import type { RangeFilter } from "@apollo/trades/range";
import { describe, expect, test } from "bun:test";
import {
  parseObjektSearch,
  type SearchVocabulary,
} from "../src/lib/universal/objekt-search";

const vocabulary: SearchVocabulary = {
  members: [
    "SeoYeon",
    "SeoAh",
    "JiWoo",
    "ChaeYeon",
    "ChaeWon",
    "NaKyoung",
    "KimLip",
    "JinSoul",
    "Choerry",
    "HyeRin",
    "YooYeon",
    "YuBin",
    "AAA",
    "S1 X S3",
    "Möbius Club",
    "DoHun",
  ],
  seasons: ["Atom01", "Binary01", "Atom02", "Spring25"],
  classes: ["First", "Special", "Double", "Zero"],
  collectionNos: ["101Z", "101A", "201Z", "301Z"],
};

function range(narrowed: Partial<RangeFilter>): RangeFilter {
  return {
    artist: [],
    member: [],
    collectionNo: [],
    season: [],
    class: [],
    on_offline: [],
    ...narrowed,
  };
}

function ranges(query: string) {
  const match = parseObjektSearch(query, vocabulary);
  return match.kind === "ranges" ? match.ranges : match;
}

describe("parseObjektSearch", () => {
  test("a blank query narrows nothing", () => {
    expect(parseObjektSearch("  , ", vocabulary)).toEqual({ kind: "all" });
  });

  test.each([
    ["a name in any casing", "SEOYEON", ["SeoYeon"]],
    ["a name without its diacritics", "mobius club", ["Möbius Club"]],
    ["an alias", "s1", ["SeoYeon"]],
    ["a unit", "oec", ["KimLip", "JinSoul", "Choerry"]],
    [
      "a unit of several words",
      "odd eye circle",
      ["KimLip", "JinSoul", "Choerry"],
    ],
    ["a pairing label", "s1 x s3", ["S1 X S3"]],
    [
      "a unit and the member spelled the same",
      "aaa",
      ["AAA", "HyeRin", "YooYeon", "NaKyoung", "YuBin"],
    ],
  ])("a member term is %s", (_, query, member) => {
    expect(ranges(query)).toEqual([range({ member })]);
  });

  test("an alias names only the members the vocabulary holds", () => {
    // the kre unit also lists SooMin, who has no collection here
    expect(ranges("kre")).toEqual([
      range({ member: ["SeoYeon", "JiWoo", "ChaeYeon"] }),
    ]);
  });

  test("a class alias names its class", () => {
    expect(ranges("dco")).toEqual([range({ class: ["Double"] })]);
  });

  test.each([
    ["with its letter", "101a", ["101A"]],
    ["without its letter", "101", ["101Z", "101A"]],
  ])("a collection number %s", (_, query, collectionNo) => {
    expect(ranges(query)).toEqual([range({ collectionNo })]);
  });

  test("terms of one column are OR'd and columns AND'd", () => {
    expect(ranges("seoyeon jiwoo 201z special")).toEqual([
      range({
        member: ["SeoYeon", "JiWoo"],
        collectionNo: ["201Z"],
        class: ["Special"],
      }),
    ]);
  });

  test.each([
    ["one letter per season number", "aa101", ["Atom02"], ["101Z", "101A"]],
    ["a single letter and a lettered number", "b201z", ["Binary01"], ["201Z"]],
  ])("a short code reads %s", (_, query, season, collectionNo) => {
    expect(ranges(query)).toEqual([range({ season, collectionNo })]);
  });

  test("each short code is its own range, narrowed by the other terms", () => {
    expect(ranges("a101 aa201 seoyeon 101z 201z")).toEqual([
      range({
        member: ["SeoYeon"],
        season: ["Atom01"],
        collectionNo: ["101Z"],
      }),
      range({
        member: ["SeoYeon"],
        season: ["Atom02"],
        collectionNo: ["201Z"],
      }),
    ]);
  });

  test("a repeated short code is one range", () => {
    expect(ranges("b201 b201z")).toEqual([
      range({ season: ["Binary01"], collectionNo: ["201Z"] }),
    ]);
  });

  test("a short code another term rules out matches nothing", () => {
    expect(ranges("atom01 aa101")).toEqual({ kind: "none", unknown: [] });
  });

  test.each([
    ["a member before a class", "do", range({ member: ["DoHun"] })],
    ["a season before a class", "sp", range({ season: ["Spring25"] })],
    ["a class once nothing else fits", "spe", range({ class: ["Special"] })],
    [
      "every name it starts",
      "chae",
      range({ member: ["ChaeYeon", "ChaeWon"] }),
    ],
  ])("a prefix names %s", (_, query, expected) => {
    expect(ranges(query)).toEqual([expected]);
  });

  test.each([
    ["swapped letters", "seoyoen", range({ member: ["SeoYeon"] })],
    ["a missing letter", "nakyung", range({ member: ["NaKyoung"] })],
    ["an extra letter", "firstt", range({ class: ["First"] })],
    [
      "a wrong letter in a four-letter term",
      "zer0",
      range({ class: ["Zero"] }),
    ],
  ])(
    "a misspelling with %s names what it is one edit from",
    (_, query, expected) => {
      expect(ranges(query)).toEqual([expected]);
    },
  );

  test.each([
    ["two edits from a name", "seoyone kimlip", ["seoyone"]],
    ["one edit from a name but under four letters", "zeo", ["zeo"]],
    ["a single letter", "s kimlip", ["s"]],
    ["a short code of no season", "zz101", ["zz101"]],
    ["a short code of no collection number", "aa999", ["aa999"]],
  ])("a term %s is unknown", (_, query, unknown) => {
    expect(parseObjektSearch(query, vocabulary)).toEqual({
      kind: "none",
      unknown,
    });
  });
});
