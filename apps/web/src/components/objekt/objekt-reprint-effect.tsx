import { useObjektEffect } from "@/hooks/use-objekt-effect";
import { getObjektFrontImageUrl } from "@/lib/client/objekt-util";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import { useMotionValue } from "motion/react";

type Props = {
  collection: Objekt.Collection;
};

/** The reprint effect over the front of a card that doesn't turn. */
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

  return <div ref={frontEffectRef} className="pointer-events-none absolute inset-0" />;
}
