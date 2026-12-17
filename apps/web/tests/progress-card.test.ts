import { describe, expect, it } from "bun:test";
import { progressStanding } from "../src/lib/universal/progress-card";

describe("progressStanding", () => {
  it.each([
    [999, 95_496, { kind: "rank", rank: 999, collectors: 95_496 }],
    [1000, 95_496, { kind: "top", percent: 2, collectors: 95_496 }],
    [1000, 10_000, { kind: "top", percent: 10, collectors: 10_000 }],
    [1001, 10_000, null],
  ] satisfies [number, number, ReturnType<typeof progressStanding>][])(
    "rank %d of %d",
    (rank, collectors, expected) => {
      expect(progressStanding({ rank, collectors, count: 1 })).toEqual(
        expected,
      );
    },
  );
});
