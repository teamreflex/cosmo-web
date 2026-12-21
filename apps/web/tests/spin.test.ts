import { describe, expect, it } from "bun:test";
import { isSpinReward } from "../src/lib/universal/spin";

describe("isSpinReward", () => {
  it.each([
    ["triples", "Cream02", "First", true],
    ["idntt", "Summer25", "Basic", true],
    ["triples", "Cream02", "Premier", true],
    ["triples", "Cream02", "Double", false],
    // only idntt spins mint Unit class
    ["idntt", "Summer25", "Unit", true],
    ["triples", "Cream02", "Unit", false],
    // Special class left tripleS spins with Binary02 and ARTMS spins with Ever01
    ["triples", "Atom02", "Special", true],
    ["triples", "Binary02", "Special", false],
    ["triples", "Cream02", "Special", false],
    ["artms", "Divine01", "Special", true],
    ["artms", "Ever01", "Special", false],
    ["idntt", "Autumn26", "Special", true],
  ])("%s %s %s: %p", (artist, season, className, expected) => {
    expect(isSpinReward({ artist, season, class: className })).toBe(expected);
  });
});
