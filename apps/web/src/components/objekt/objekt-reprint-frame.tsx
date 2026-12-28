import { lazyWithPreload } from "@/lib/lazy";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import { Suspense } from "react";
import type { PropsWithChildren } from "react";
import { ErrorBoundary } from "react-error-boundary";

// only a grid with a reprint under the pointer needs it
const ObjektReprintEffect = lazyWithPreload(() => import("./objekt-reprint-effect"));

type Props = PropsWithChildren<{
  collection: Objekt.Collection;
  isHovered: boolean;
}>;

/**
 * Frames a Reprint Series copy's card in a grid with the rainbow border, and plays the reprint
 * effect while the pointer is over it. The effect has a border and glow of its own, which reach
 * past the card, so the still border fades out for it. Its children are what the card prints over
 * its photo, which go over the effect and under the border.
 */
export default function ObjektReprintFrame({ children, collection, isHovered }: Props) {
  return (
    <>
      {isHovered && (
        <ErrorBoundary fallback={null}>
          <Suspense fallback={null}>
            <ObjektReprintEffect collection={collection} />
          </Suspense>
        </ErrorBoundary>
      )}
      {children}
      <div className="pointer-events-none absolute inset-0 z-10 rounded-photocard rs-rim transition-opacity duration-300 peer-has-[canvas]/effect:opacity-0" />
    </>
  );
}
