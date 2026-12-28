import { describe, expect, it, test } from "bun:test";
import { hasReprint, reprintLineup } from "../src/reprints";

describe("hasReprint", () => {
  it.each([
    ["triples", "Atom01", "First", "101Z", "online", true],
    ["artms", "Ever01", "Special", "206Z", "online", true],
    ["artms", "Ever01", "Special", "207Z", "online", false],
    // tripleS' Atom01 grids grant 216 to 219 where the others grant 203 to 206
    ["triples", "Atom01", "Special", "202Z", "online", true],
    ["triples", "Atom01", "Special", "203Z", "online", false],
    ["triples", "Atom01", "Special", "214Z", "online", false],
    ["triples", "Atom01", "Special", "219Z", "online", true],
    ["artms", "Atom01", "Special", "219Z", "online", false],
    ["triples", "Atom01", "First", "101A", "offline", false],
    ["triples", "Ever01", "Premier", "402Z", "online", true],
    ["triples", "Ever01", "Premier", "401A", "offline", false],
    ["triples", "Atom01", "Welcome", "100Z", "online", false],
    ["triples", "Atom02", "First", "101Z", "online", false],
    // the edges of a range, and the same number for the other artist
    ["artms", "Binary01", "Double", "313Z", "online", false],
    ["artms", "Binary01", "Double", "314Z", "online", true],
    ["artms", "Binary01", "Double", "321Z", "online", true],
    ["artms", "Binary01", "Double", "322Z", "online", false],
    ["triples", "Binary01", "Double", "314Z", "online", false],
  ] as const)(
    "%s %s %s %s %s: %p",
    (artist, season, className, collectionNo, onOffline, expected) => {
      expect(hasReprint({ artist, season, class: className, collectionNo, onOffline })).toBe(
        expected,
      );
    },
  );
});

test("reprintLineup names exactly the Specials and Doubles hasReprint allows", () => {
  const numbers = Array.from({ length: 500 }, (_, index) => `${index}Z`);
  for (const { artist, season, specials, doubles } of reprintLineup()) {
    const allowed = (className: string) =>
      numbers.filter((collectionNo) =>
        hasReprint({ artist, season, class: className, collectionNo, onOffline: "online" }),
      );
    expect(specials).toEqual(allowed("Special"));
    expect(doubles).toEqual(allowed("Double"));
  }
});
