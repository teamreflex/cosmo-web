import { describe, expect, it, test } from "bun:test";
import { nameLines, nameSize, sameName } from "../src/lib/universal/event-card";

describe("sameName", () => {
  it.each([
    ["EVOLution <⟡>", "evolution", true],
    ["Binary01", "Binary02", false],
  ])("%s and %s", (a, b, expected) => {
    expect(sameName(a, b)).toBe(expected);
  });
});

test("nameSize sets a long name at the largest size that fits three lines", () => {
  const name =
    "Visionary Vision <Performante> MyMusicTaste Showcase Encore Weekend Edition";
  const size = nameSize(name);
  expect(nameLines(name, size)).toBeLessThanOrEqual(3);
  expect(nameLines(name, size + 2)).toBeGreaterThan(3);
});
