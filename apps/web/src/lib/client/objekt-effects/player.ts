import { isFaceVisible } from "@/hooks/use-card-flip";
import type { MotionValue } from "motion/react";
import {
  acquireRenderer,
  type CardSide,
  type EffectRenderer,
  type ObjektEffectName,
  type Photo,
  type Program,
  releaseRenderer,
} from "./renderer";

export { warmUp } from "./renderer";

type Face = {
  /** where the canvas goes while this side shows, which turns with it */
  slot: HTMLElement;
  /** the image on this side, or null when it shows anything else, such as a video */
  image: string | null;
};

type Options = {
  name: ObjektEffectName;
  /** a card that never turns has no back */
  faces: { front: Face; back: Face | null };
  rotation: MotionValue<number>;
  tilt: MotionValue<number>;
  /** draw one settled moment instead of moving on its own */
  isStill: boolean;
};

/** A moment past every intro, for a viewer who asked for less motion. */
const STILL_SECONDS = 6;
const FADE_MS = 300;

/**
 * Plays an effect on a card until the returned function is called. The card shows as normal
 * until the shader and photo are ready, and the effect fades in over it.
 */
export function playObjektEffect({ name, faces, rotation, tilt, isStill }: Options) {
  const renderer = acquireRenderer();
  if (!renderer) return () => {};

  const { canvas } = renderer;
  canvas.style.position = "absolute";
  canvas.style.opacity = "0";

  const ready: Partial<Record<CardSide, { program: Program; photo: Photo | null }>> = {};
  let frame = 0;
  let isStopped = false;
  let startedAt: number | undefined;
  let lastDrawn = "";
  let size = { width: 0, height: 0 };
  let isOnScreen = true;

  async function load(side: CardSide, { slot, image }: Face, current: EffectRenderer) {
    const [photo, full] =
      image === null
        ? [null, null]
        : await Promise.all([
            current.loadPhoto(image, slot.offsetWidth),
            current.getProgram(name, false),
          ]);
    const program = photo && full ? full : await current.getProgram(name, true);
    if (!isStopped) {
      ready[side] = { program, photo };
    } else if (photo) {
      current.deletePhoto(photo);
    }
  }

  function draw(now: number) {
    frame = requestAnimationFrame(draw);
    const degrees = rotation.get();
    const isFront = isFaceVisible(degrees, 0);
    const side = isFront ? "front" : "back";
    const face = ready[side];
    const slot = faces[side]?.slot;
    // nothing to see edge-on
    if (!renderer || !face || !slot || !isOnScreen || size.width === 0) return;
    if (!isFront && !isFaceVisible(degrees, 180)) return;

    const pose = { ...size, degrees: isFront ? degrees : degrees + 180, tilt: tilt.get(), isFront };
    if (isStill) {
      const drawn = Object.values(pose).join();
      if (drawn === lastDrawn) return;
      lastDrawn = drawn;
    }

    if (canvas.parentElement !== slot) slot.append(canvas);
    if (startedAt === undefined) {
      startedAt = now;
      canvas.animate({ opacity: [0, 1] }, FADE_MS);
      canvas.style.opacity = "1";
    }
    const time = isStill ? STILL_SECONDS : (now - startedAt) / 1000;
    renderer.draw({ effect: name, ...face, pose: { ...pose, time } });
  }

  const { front, back } = faces;
  const resize = new ResizeObserver(() => {
    size = { width: front.slot.offsetWidth, height: front.slot.offsetHeight };
  });
  const visibility = new IntersectionObserver((entries) => {
    isOnScreen = entries.at(-1)?.isIntersecting ?? true;
  });
  resize.observe(front.slot);
  visibility.observe(front.slot);
  // the back waits its turn, so it never holds up the side on show
  void load("front", front, renderer).then(() => back && load("back", back, renderer));
  frame = requestAnimationFrame(draw);

  return () => {
    isStopped = true;
    cancelAnimationFrame(frame);
    resize.disconnect();
    visibility.disconnect();
    for (const face of Object.values(ready)) {
      if (face.photo) renderer.deletePhoto(face.photo);
    }
    releaseRenderer(renderer);
  };
}
