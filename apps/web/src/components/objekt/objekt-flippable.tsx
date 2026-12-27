import { CARD_EDGE_COLOR, useCardFlip } from "@/hooks/use-card-flip";
import { useCrystalSnow, useSnowGestures } from "@/hooks/use-crystal-snow";
import { useObjektEffect } from "@/hooks/use-objekt-effect";
import { m } from "@/i18n/messages";
import { getObjektBackImageUrl, getObjektFrontImageUrl } from "@/lib/client/objekt-util";
import { lazyWithPreload } from "@/lib/lazy";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import { hasReprint } from "@apollo/cosmo/reprints";
import { Suspense, useState } from "react";
import type { PropsWithChildren } from "react";
import { ErrorBoundary } from "react-error-boundary";
import ObjektAudio from "./objekt-audio";
import ObjektBack from "./objekt-back";
import ObjektReprintToggle from "./objekt-reprint-toggle";

const ObjektVideo = lazyWithPreload(() => import("./objekt-video"));

type Props = PropsWithChildren<{
  collection: Objekt.Collection;
  /** whether the card starts out as its Reprint Series version, for a copy that is one */
  isReprint?: boolean;
}>;

/** Clips a face's contents to the card, leaving the face free for an effect that draws past it. */
const FACE_CLIP =
  "absolute inset-0 rounded-photocard [clip-path:inset(0_round_--theme(--radius-photocard))]";

/**
 * Drag to turn and tilt, flick to flip, tap to turn over.
 * Used for:
 * - Inside a MetadataDialog
 * - Upon grid reward
 * - When scanning an objekt
 */
export default function FlippableObjekt({ children, collection, isReprint = false }: Props) {
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [reprintOn, setReprintOn] = useState(isReprint);
  const canReprint = hasReprint(collection);
  // the Reprint Series version has a tag and an effect of its own, in place of the snow
  const showsReprint = canReprint && reprintOn;
  const hasPlayer = collection.hasAudio && collection.frontMedia !== null;
  const isSnowing = useCrystalSnow((state) => state.isOn);
  const onSwing = useSnowGestures(!showsReprint);
  const { sceneRef, frontRef, backRef, svgRef, edgeRef, rotation, tilt, handlers } =
    useCardFlip(onSwing);

  const frontImage = getObjektFrontImageUrl(collection, "grid");
  const backImage = collection.backImage === "" ? null : getObjektBackImageUrl(collection);
  const video = !collection.hasAudio || audioPlaying ? collection.frontMedia : null;

  const { frontEffectRef, backEffectRef } = useObjektEffect({
    name: showsReprint ? "reprint" : isSnowing ? "snow" : null,
    frontImage: video ? null : frontImage,
    backImage,
    rotation,
    tilt,
  });

  const image = <img className="absolute" src={frontImage} alt={collection.collectionId} />;

  return (
    <div className="@container">
      <div
        ref={sceneRef}
        role="button"
        tabIndex={0}
        aria-label={m.aria_flip_objekt()}
        style={{
          "--objekt-background-color": collection.backgroundColor,
          "--objekt-text-color": collection.textColor,
        }}
        // dragging the card turns it rather than swiping away a drawer it sits in
        data-base-ui-swipe-ignore
        {...handlers}
        // vertical swipes still scroll the page on touch, which cancels the drag and settles the card
        className="relative aspect-photocard w-full touch-pan-y object-contain select-none focus:outline-none"
      >
        {/*
         * the card's own thickness, swept between the two faces. The edge
         * spills past the card as it turns, drawn by overflow-visible so it
         * never widens a scroll container the way a larger box would
         */}
        <svg
          ref={svgRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-visible"
        >
          <path ref={edgeRef} d="" fill={CARD_EDGE_COLOR} />
        </svg>

        {/* front */}
        <div ref={frontRef} className="absolute inset-0 rounded-photocard will-change-transform">
          <div className={FACE_CLIP}>
            {video ? (
              <ErrorBoundary fallback={image}>
                <Suspense fallback={image}>
                  <ObjektVideo videoSrc={video} muted={!collection.hasAudio} />
                </Suspense>
              </ErrorBoundary>
            ) : (
              image
            )}
          </div>

          {/* over the photo, which it redraws, and under everything printed on the card */}
          <div ref={frontEffectRef} className="pointer-events-none absolute inset-0" />

          <div className={FACE_CLIP}>
            {(canReprint || hasPlayer) && (
              <div className="absolute bottom-0 left-0 isolate flex h-7 items-center gap-1.5 rounded-tr-photocard bg-(--objekt-background-color) p-1 text-(--objekt-text-color) sm:h-9 sm:gap-2 sm:p-2">
                {canReprint && (
                  <ObjektReprintToggle
                    isOn={reprintOn}
                    onToggle={() => setReprintOn((isOn) => !isOn)}
                  />
                )}
                {hasPlayer && (
                  <ObjektAudio playing={audioPlaying} onToggle={() => setAudioPlaying((p) => !p)} />
                )}
              </div>
            )}
            {showsReprint && (
              <img
                src="/reprint-tag.png"
                alt="RS"
                className="pointer-events-none absolute top-[3.3%] left-[5%] w-[12%]"
              />
            )}
            {children}
          </div>
        </div>

        {/* back — hidden until the card turns past edge-on */}
        <div
          ref={backRef}
          className="invisible absolute inset-0 rounded-photocard will-change-transform"
        >
          <div className={FACE_CLIP}>
            {backImage === null ? (
              <ObjektBack collection={collection} />
            ) : (
              <img className="absolute" src={backImage} alt={collection.collectionId} />
            )}
          </div>

          <div ref={backEffectRef} className="pointer-events-none absolute inset-0" />
        </div>
      </div>
    </div>
  );
}
