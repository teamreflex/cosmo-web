import type { ObjektEffectName } from "@/lib/client/objekt-effects/renderer";
import { noop } from "@tanstack/react-query";
import { useReducedMotion } from "motion/react";
import type { MotionValue } from "motion/react";
import { useEffect, useRef } from "react";

const loadPlayer = () => import("@/lib/client/objekt-effects/player");

/**
 * Downloads and compiles an effect ahead of time, such as when the pointer reaches something that
 * will show it.
 */
export function preloadObjektEffect(name: ObjektEffectName) {
  void loadPlayer()
    .then((player) => player.warmUp(name))
    .catch(noop);
}

type Options = {
  name: ObjektEffectName | null;
  /** the image on each side, or null when the side shows anything else, such as a video */
  frontImage: string | null;
  backImage: string | null;
  rotation: MotionValue<number>;
  tilt: MotionValue<number>;
};

/**
 * Plays an effect over a card. Each returned ref goes on an empty element filling its side of the
 * card, which the effect draws into and past. A card that never turns leaves the back one out.
 */
export function useObjektEffect({ name, frontImage, backImage, rotation, tilt }: Options) {
  const frontEffectRef = useRef<HTMLDivElement>(null);
  const backEffectRef = useRef<HTMLDivElement>(null);
  const isStill = useReducedMotion() ?? false;

  useEffect(() => {
    const front = frontEffectRef.current;
    const back = backEffectRef.current;
    if (name === null || !front) return;

    let isCancelled = false;
    let stop: () => void = noop;
    // without the effect the card is only plainer, so a failed download is left alone
    void loadPlayer()
      .then((player) => {
        if (isCancelled) return;
        stop = player.playObjektEffect({
          name,
          faces: {
            front: { slot: front, image: frontImage },
            back: back && { slot: back, image: backImage },
          },
          rotation,
          tilt,
          isStill,
        });
      })
      .catch(noop);

    return () => {
      isCancelled = true;
      stop();
    };
  }, [name, frontImage, backImage, rotation, tilt, isStill]);

  return { frontEffectRef, backEffectRef };
}
