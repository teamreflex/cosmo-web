import { describe, expect, it } from "bun:test";
import { objektInk } from "../src/lib/universal/objekt-card";

describe("objektInk", () => {
  it.each([
    // a stored colour prints as it is, however little it contrasts
    ["#000000", "#2e3192", "#000000"],
    // an unreadable colour takes whichever of black and white reads better
    [null, "#000000", "#ffffff"],
    [null, "#f9f8f2", "#000000"],
  ])("%s on %s prints %s", (text, background, expected) => {
    expect(objektInk(text, background)).toBe(expected);
  });
});
