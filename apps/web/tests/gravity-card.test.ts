import { describe, expect, it } from "bun:test";
import { resultKey, resultsFinal } from "../src/lib/universal/gravity-card";

describe("resultsFinal", () => {
  const end = new Date("2026-11-27T04:04:00Z");

  it.each([
    ["a minute before voting ends", new Date("2026-11-27T04:03:00Z"), 0, false],
    ["as voting ends", end, 0, true],
    ["while votes are still being revealed", end, 3, false],
  ])("%s", (_, now, unrevealed, expected) => {
    expect(resultsFinal(end, now, unrevealed)).toBe(expected);
  });
});

describe("resultKey", () => {
  it("ranks by COMO and folds everything past the top five into others", () => {
    const key = resultKey(
      [10, 70, 5, 40, 20, 30, 1, 2].map((como, index) => ({
        title: `Member ${index}`,
        como,
      })),
      false,
    );
    expect(key.rows.map((row) => row.como)).toEqual([70, 40, 30, 20, 10]);
    expect(key.others).toEqual({ count: 3, como: 8 });
    expect(key.total).toBe(178);
  });

  it("ranks equal amounts by title, as the gravity page does", () => {
    const key = resultKey(
      [
        { title: "Love Me Like", como: 0 },
        { title: "Algorithm", como: 0 },
        { title: "Why Not?", como: 3 },
      ],
      false,
    );
    expect(key.rows.map((row) => row.title)).toEqual([
      "Why Not?",
      "Algorithm",
      "Love Me Like",
    ]);
  });
});
