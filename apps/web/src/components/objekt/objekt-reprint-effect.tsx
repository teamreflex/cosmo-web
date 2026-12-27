import { useObjektEffect } from "@/hooks/use-objekt-effect";
import { getObjektFrontImageUrl } from "@/lib/client/objekt-util";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import { useMotionValue } from "motion/react";

type Props = {
  collection: Objekt.Collection;
};

/**
 * The reprint effect over the front of a card that doesn't turn. Its canvas appears once it is ready
 * to draw, which is when the card's still border gives way to the effect's own.
 */
export default function ObjektReprintEffect({ collection }: Props) {
  const rotation = useMotionValue(0);
  const tilt = useMotionValue(0);
  const { frontEffectRef } = useObjektEffect({
    name: "reprint",
    frontImage: getObjektFrontImageUrl(collection, "grid"),
    backImage: null,
    rotation,
    tilt,
  });

  return <div ref={frontEffectRef} className="peer/effect pointer-events-none absolute inset-0" />;
}
