import { describe, expect, it } from "bun:test";
import { mintComo } from "../src/receipts";
import { gridReward, mixedMints, spinRewards } from "./fixtures/receipts";

describe("mintComo", () => {
  it("reads a mint without a COMO log as 0", () => {
    expect(Object.fromEntries(mintComo(spinRewards))).toEqual({ "32766542": 0, "32766543": 0 });
  });

  it("gives each mint of a transaction its own amount", () => {
    expect(Object.fromEntries(mintComo(mixedMints))).toEqual({
      "32766270": 0,
      "32766271": 0,
      "32766272": 1,
      "32766273": 0,
    });
  });

  it("counts a grid reward's COMO once, without the community pool's", () => {
    expect(Object.fromEntries(mintComo(gridReward))).toEqual({ "32765253": 1 });
  });
});
