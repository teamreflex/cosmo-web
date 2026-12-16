import { describe, expect, test } from "bun:test";
import { userCollectionFrontendSchema } from "../src/lib/universal/parsers";

describe("profile search param", () => {
  test.each([
    ["spaces around a search are trimmed", " oec aa101 ", "oec aa101"],
    ["a blank search is no search", "   ", undefined],
    [
      "a search at the limit once trimmed is kept",
      `${"a".repeat(64)} `,
      "a".repeat(64),
    ],
    ["a search over the limit is dropped", "a".repeat(65), undefined],
  ])("%s", (_, search, expected) => {
    expect(userCollectionFrontendSchema.parse({ search }).search).toBe(
      expected,
    );
  });
});
