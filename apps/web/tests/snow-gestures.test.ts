import { describe, expect, test } from "bun:test";
import {
  createKonamiTracker,
  createShakeTracker,
  KONAMI_CODE,
  SHAKE_SWINGS,
} from "../src/lib/universal/snow-gestures";

const type = (keys: readonly string[]) => {
  const track = createKonamiTracker();
  return keys.map(track).at(-1);
};

describe("konami code", () => {
  test("counts an extra key before it as a fresh start", () => {
    expect(type(["ArrowUp", ...KONAMI_CODE])).toBe(KONAMI_CODE.length);
  });

  test("starts over on a wrong key", () => {
    expect(type([...KONAMI_CODE.slice(0, 9), "x", "a"])).toBe(0);
  });
});

/** Drags through the positions, one every `interval` ms, and returns the most swings counted. */
const drag = (positions: readonly number[], interval: number) => {
  const track = createShakeTracker();
  return Math.max(...positions.map((position, i) => track(position, i * interval)));
};

describe("card shake", () => {
  test("is five quick swings back and forth", () => {
    expect(drag([0.3, 0, 0.3, 0, 0.3], 200)).toBe(SHAKE_SWINGS);
  });

  test("measures a swing from where the last one turned, not where the drag began", () => {
    expect(drag([0.3, 0.6, 0.35, 0.6, 0.35, 0.6], 200)).toBe(SHAKE_SWINGS);
  });

  test("ignores a hand that only trembles", () => {
    expect(drag([0.3, 0.15, 0.3, 0.15, 0.3, 0.15], 50)).toBe(1);
  });

  test("isn't turning the card over and back slowly", () => {
    expect(drag([0.8, 0, 0.8, 0, 0.8, 0], 500)).toBeLessThan(SHAKE_SWINGS);
  });
});
