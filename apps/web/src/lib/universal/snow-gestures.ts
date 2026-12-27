/** Lowercase, so caps lock doesn't matter. */
export const KONAMI_CODE = [
  "arrowup",
  "arrowup",
  "arrowdown",
  "arrowdown",
  "arrowleft",
  "arrowright",
  "arrowleft",
  "arrowright",
  "b",
  "a",
] as const;

/**
 * Follows someone typing the Konami code. Each key returns how far into the code they are, so a
 * wrong key can still be the start of another try.
 */
export function createKonamiTracker() {
  let typed: string[] = [];

  return (key: string) => {
    typed = [...typed, key.toLowerCase()].slice(-KONAMI_CODE.length);
    for (let length = typed.length; length > 0; length--) {
      if (typed.slice(-length).join() === KONAMI_CODE.slice(0, length).join()) return length;
    }
    return 0;
  };
}

/** How far a drag goes before it counts as a swing, in card widths. */
const SWING_DISTANCE = 0.2;
/** Swings that make a shake, each reversing the one before. */
export const SHAKE_SWINGS = 5;
/** Turning a card over and back to look at it takes longer than this. */
const SHAKE_WINDOW_MS = 1500;

/**
 * Follows one drag across a card. Each position, in card widths, returns how many quick swings in
 * a row it completes, or 0 when it doesn't complete one.
 */
export function createShakeTracker() {
  let swings: number[] = [];
  let direction = 0;
  /** the furthest point of the swing under way, which the next one is measured from */
  let furthest = 0;

  return (position: number, time: number) => {
    const travel = position - furthest;
    if (Math.sign(travel) === direction) {
      furthest = position;
      return 0;
    }
    if (Math.abs(travel) < SWING_DISTANCE) return 0;

    direction = Math.sign(travel);
    furthest = position;
    swings = [...swings.filter((swing) => time - swing <= SHAKE_WINDOW_MS), time];
    const count = swings.length;
    if (count === SHAKE_SWINGS) swings = [];
    return count;
  };
}
