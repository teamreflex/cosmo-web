import { describe, expect, it } from "bun:test";
import {
  kstDays,
  kstRange,
  objektCardName,
} from "../src/lib/universal/og-card";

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

describe("kstDays", () => {
  it.each([
    ["2026-11-26T15:00:00Z", "2026-11-27T14:59:00Z", "Nov 27, 2026"],
    ["2026-04-21T15:00:00Z", "2026-04-26T03:00:00Z", "Apr 22 – Apr 26, 2026"],
    [
      "2025-12-31T14:00:00Z",
      "2026-01-03T03:00:00Z",
      "Dec 31, 2025 – Jan 3, 2026",
    ],
  ])("%s to %s reads %s in Seoul", (start, end, expected) => {
    expect(kstDays(new Date(start), new Date(end))).toBe(expected);
  });
});
