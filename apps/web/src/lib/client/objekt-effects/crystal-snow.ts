import { type CardPose, type Uniforms, VIEW_DISTANCE } from "./pose";

/**
 * COSMO's event effect: falling snow, and snowflakes that settle around the card's edge or drift
 * past it. Layout and motion are COSMO's.
 */

/** Seconds for the ice and the snowflakes to appear. */
const REVEAL_SECONDS = 2.1;

type Snowflake = {
  x: number;
  radius: number;
  /** height above the card, which sets how far it slides as the card tilts */
  z: number;
  /** varies each flake's phase, and staggers when it appears */
  order: number;
  /** varies its shape */
  layer: number;
} & (
  | { falls: false; y: number; angle: number; spin: number }
  | {
      falls: true;
      speed: number;
      offset: number;
      flip: number;
    }
);

// x, y, radius, angle, z, spin, order, layer; positions are fractions of the card's width from its centre
const settled = ([x, y, radius, angle, z, spin, order, layer]: readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
]): Snowflake => ({ falls: false, x, y, radius, angle, z, spin, order, layer });

// x, radius, z, speed, offset, flip, order, layer
const falling = ([x, radius, z, speed, offset, flip, order, layer]: readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
]): Snowflake => ({ falls: true, x, radius, z, speed, offset, flip, order, layer });

/**
 * The shader draws the first 12 on the left half of the card and the rest on the right, so a
 * pixel never tests flakes that can't reach it. Within a half, later ones are drawn on top.
 */
const SNOWFLAKES = [
  settled([-0.33, -0.52, 0.036, 0.2, 0.04, 0.0647, 7, 1]),
  settled([-0.085, -0.735, 0.03, 0.5, 0.04, -0.0634, 8, 2]),
  settled([-0.4, 0.77, 0.026, 0.1, 0.04, -0.0734, 10, 4]),
  settled([-0.462, -0.33, 0.028, 0.7, 0.04, 0.069, 11, 5]),
  settled([-0.235, -0.765, 0.058, -0.3, 0.06, 0.0994, 3, 6]),
  settled([-0.485, 0.735, 0.05, 0.3, 0.06, -0.0694, 6, 8]),
  settled([-0.505, -0.47, 0.062, 0.5, 0.07, -0.1006, 2, 10]),
  falling([-0.44, 0.0309, 0.089, 0.0518, 0, 0.675, 0, 14]),
  settled([-0.42, -0.69, 0.118, 0.18, 0.09, -0.0612, 0, 15]),
  falling([-0.47, 0.0237, 0.105, 0.0434, 0.785, 0.7264, 5, 16]),
  falling([-0.52, 0.0248, 0.1055, 0.0468, 0.714, 0.9373, 2, 17]),
  falling([-0.36, 0.0249, 0.1271, 0.0444, 0.071, 0.9296, 3, 19]),
  settled([0.35, 0.64, 0.026, 0.2, 0.03, -0.0614, 12, 0]),
  settled([0.175, 0.735, 0.03, -0.4, 0.04, 0.0915, 9, 3]),
  settled([0.3, 0.772, 0.058, 0.4, 0.06, -0.0793, 4, 7]),
  settled([0.47, -0.772, 0.034, 0.4, 0.06, 0.0855, 13, 9]),
  settled([0.468, 0.764, 0.1, -0.2, 0.08, 0.0549, 1, 11]),
  settled([0.56, 0.56, 0.042, 0.1, 0.08, 0.069, 5, 12]),
  falling([0.575, 0.0269, 0.0814, 0.0515, 0.357, 0.633, 1, 13]),
  falling([0.565, 0.0239, 0.1124, 0.0445, 0.428, 0.7951, 4, 18]),
];

const NO_FLAKES = SNOWFLAKES.flatMap(() => [0, 0, 0, 0]);

function smoothstep(from: number, to: number, value: number) {
  const t = Math.max(0, Math.min((value - from) / (to - from), 1));
  return t * t * (3 - 2 * t);
}

/** Where a flake is on this frame, which way up, and how large. */
function moveFlake(flake: Snowflake, time: number, reveal: number, lean: number) {
  const start = flake.falls ? 0.5 + 0.02 * flake.order : 0.2 + 0.026 * flake.order;
  const grow = Math.max(0, Math.min((reveal - start) / 0.3, 1));
  // overshoots its size and springs back
  const size = 1 - (1 - grow) ** 3 * Math.cos(grow * 7);

  if (!flake.falls) {
    return {
      x: flake.x,
      y: flake.y + 0.004 * Math.sin(time * 0.9 + flake.layer * 1.7),
      turn: flake.angle + (1 - Math.min(size, 1)) * 1.6 + time * flake.spin + lean * 0.6,
      squash: 0.9 + 0.1 * Math.sin(time * 0.6 + flake.order * 1.7),
      size,
    };
  }

  const fall = (time * flake.speed + flake.offset) % 1;
  return {
    x: flake.x + 0.03 * Math.sin(fall * 8 + flake.order * 1.3),
    y: -0.7 + 1.58 * fall,
    turn: (flake.order % 2 ? 0.35 : -0.35) * time + flake.order,
    squash: 0.45 + 0.55 * Math.abs(Math.cos(time * flake.flip + flake.order * 1.1)),
    size: size * smoothstep(0, 0.1, fall) * (1 - smoothstep(0.88, 1, fall)),
  };
}

export function crystalSnowUniforms({
  width,
  height,
  degrees,
  tilt,
  time,
  isFront,
}: CardPose): Uniforms {
  const yaw = (degrees * Math.PI) / 180;
  const pitch = (tilt * Math.PI) / 180;
  const facing = Math.cos(pitch) * Math.cos(yaw);
  const lean = -Math.cos(pitch) * Math.sin(yaw);
  const reveal = smoothstep(0, REVEAL_SECONDS, time);

  const flakes: number[] = [];
  const flakeSizes: number[] = [];
  if (isFront) {
    for (const flake of SNOWFLAKES) {
      const { x, y, turn, squash, size } = moveFlake(flake, time, reveal, lean);
      flakes.push(x, y, Math.cos(turn), Math.sin(turn));
      flakeSizes.push(
        size > 0.02 ? size * flake.radius : 0,
        squash,
        flake.z,
        (flake.layer * 0.271) % 1,
      );
    }
  }

  return {
    size: [width, height],
    ax: [Math.cos(yaw), Math.sin(pitch) * Math.sin(yaw), lean],
    ay: [0, Math.cos(pitch), Math.sin(pitch)],
    az: [Math.sin(yaw), -Math.sin(pitch) * Math.cos(yaw), facing],
    time: [time],
    reveal: [reveal],
    eyeZ: [(Math.max(facing, 0.7) * VIEW_DISTANCE) / width],
    // the back gets the snow and ice, but no flakes
    hasFlakes: [isFront ? 1 : 0],
    flakes: isFront ? flakes : NO_FLAKES,
    flakeSizes: isFront ? flakeSizes : NO_FLAKES,
  };
}
