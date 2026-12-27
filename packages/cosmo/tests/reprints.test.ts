import { describe, expect, it } from "bun:test";
import { hasReprint } from "../src/reprints";

describe("hasReprint", () => {
  it.each([
    ["triples", "Atom01", "First", "101Z", "online", true],
    ["artms", "Ever01", "Special", "207Z", "online", true],
    ["triples", "Atom01", "First", "101A", "offline", false],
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
