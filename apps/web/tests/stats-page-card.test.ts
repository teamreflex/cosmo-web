import { describe, expect, it } from "bun:test";
import { millionsLabel } from "../src/lib/universal/stats-page-card";

describe("millionsLabel", () => {
  it.each([
    [43_199_999, "43.1M+"],
    [43_200_000, "43.2M+"],
  ])("%d reads %s", (count, expected) => {
    expect(millionsLabel(count)).toBe(expected);
  });
});
