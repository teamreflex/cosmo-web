import { describe, expect, it } from "bun:test";
import { kstRange, objektCardName } from "../src/lib/universal/og-card";

describe("objektCardName", () => {
  it.each([
    [
      { artist: "triples", season: "Binary02", collectionNo: "349Z" },
      "SeoYeon BB349Z",
    ],
    [
      { artist: "idntt", season: "Winter26", collectionNo: "201A" },
      "SeoYeon Winter26 201A",
    ],
  ])("%o reads %s", (collection, expected) => {
    expect(objektCardName({ member: "SeoYeon", ...collection })).toBe(expected);
  });
});

describe("kstRange", () => {
  it("prints start and end in Seoul's time, labelled once", () => {
    expect(
      kstRange(
        new Date("2026-04-22T01:00:00Z"),
        new Date("2026-04-25T15:00:00Z"),
      ),
    ).toEqual(["Apr 22, 2026, 10:00 AM ~", "Apr 26, 2026, 12:00 AM KST"]);
  });
});
