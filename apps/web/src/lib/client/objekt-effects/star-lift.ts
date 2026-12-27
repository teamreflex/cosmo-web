import type { CardPose, Uniforms } from "./pose";

/**
 * COSMO's Reprint Series effect: an opal sheen, a glass frame, and stars raised off the card.
 */

/** The turn at which the sheen has slid as far as it does at full tilt. */
const YAW_DEGREES = 35;
const TILT_DEGREES = 30;

export function starLiftUniforms({
  width,
  height,
  degrees,
  tilt,
  time,
  isFront,
}: CardPose): Uniforms {
  // the turn as -180 to 180, however many times the card has gone round
  const yaw = (((degrees % 360) + 540) % 360) - 180;

  return {
    size: [width, height],
    angle: [yaw / YAW_DEGREES, -tilt / TILT_DEGREES],
    time: [time],
    front: [isFront ? 1 : 0],
  };
}
