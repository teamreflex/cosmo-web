import { describe, expect, it, test } from "bun:test";
import { parseColour } from "../src/lib/universal/colour";

describe("parseColour", () => {
  it.each([
    ["#FFDD00", "#ffdd00"],
    [" #E07B36 ", "#e07b36"],
    ["fbfad7", "#fbfad7"],
    ["rgb(117, 251, 76)", "#75fb4c"],
  ])("%p reads %s", (value, expected) => {
    expect(parseColour(value)).toBe(expected);
  });

  test("anything else is unreadable", () => {
    expect(parseColour("#7328D")).toBeNull();
  });
});
