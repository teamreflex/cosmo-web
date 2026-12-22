import { expect, test } from "bun:test";
import { ABSTRACT_START, BASE_START, chainAt } from "../src/index";

test.each([
  ["just before the move to Abstract", ABSTRACT_START.getTime() - 1, "polygon"],
  ["at the move to Abstract", ABSTRACT_START.getTime(), "abstract"],
  ["just before the move to Base", BASE_START.getTime() - 1, "abstract"],
  ["at the move to Base", BASE_START.getTime(), "base"],
] as const)("%s", (_, timestamp, chain) => {
  expect(chainAt(timestamp)).toBe(chain);
});
