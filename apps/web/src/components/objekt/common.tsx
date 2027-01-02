import { useImageLoaded } from "@/hooks/use-image-loaded";
import { useObjektBands } from "@/hooks/use-objekt-bands";
import { m } from "@/i18n/messages";
import { getObjektFrontImageUrl } from "@/lib/client/objekt-util";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import type { PropsWithClassName } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { bands } from "@apollo/cosmo/bands";
import { toUiArtist } from "@apollo/cosmo/types/common";
import { formatSerial } from "@apollo/util";
import { Fragment, useCallback, useState } from "react";
import type { ComponentProps, PropsWithChildren } from "react";
import ArtistLogo from "./artist-logo";
import { getVariantGradient, getVariantRibbon } from "./variant-gradients";

type ObjektSidebarProps = {
  collection: Pick<
    Objekt.Collection,
    "artist" | "bandImageUrl" | "class" | "collectionNo" | "member"
  >;
  serial?: number;
};

const fontSizeConfig = {
  collection: 0.55,
  name: 0.45,
} as const;

type SidebarTextProps = PropsWithChildren<{
  type: keyof typeof fontSizeConfig;
  className?: string;
}>;

function SidebarText(props: SidebarTextProps) {
  return (
    <span
      className={props.className}
      style={{
        fontSize: `${fontSizeConfig[props.type] * 100}cqw`,
        lineHeight: "100cqw",
      }}
    >
      {props.children}
    </span>
  );
}

/**
 * Band display state: whether to render the band at all, whether this artist
 * uses a custom band image, and the background fallback while it loads.
 */
function useBandDisplay(collection: Pick<Objekt.Collection, "artist" | "bandImageUrl" | "class">) {
  const { hidden } = useObjektBands();
  const { isLoaded, checkDecoded, onLoad } = useImageLoaded(false);
  const [bandFailed, setBandFailed] = useState(false);
  const bandLoaded = isLoaded && !bandFailed;

  // a band can load or fail before hydration attaches its handlers
  const checkBand = useCallback(
    (img: HTMLImageElement | null) => {
      checkDecoded(img);
      if (img?.complete && img.naturalWidth === 0) setBandFailed(true);
    },
    [checkDecoded],
  );

  const artist = toUiArtist(collection.artist);
  const useCustomBand = artist === "idntt";
  const bandImageUrl =
    collection.bandImageUrl ??
    (artist === undefined ? undefined : bands[artist].get(collection.class));
  const useBackground = useCustomBand && (!bandImageUrl || !bandLoaded);
  const showBand =
    // handle tripleS/ARTMS
    useCustomBand === false ||
    // handle idntt
    (!hidden && (useBackground || useCustomBand));

  return {
    artist,
    bandImageUrl,
    bandLoaded,
    bandImageProps: { ref: checkBand, onLoad, onError: () => setBandFailed(true) },
    showBand,
    useBackground,
    useCustomBand,
  };
}

export function ObjektSidebar({ collection, serial }: ObjektSidebarProps) {
  const {
    artist,
    bandImageUrl,
    bandLoaded,
    bandImageProps,
    showBand,
    useBackground,
    useCustomBand,
  } = useBandDisplay(collection);

  /**
   * sometimes the first element in the grid is a couple pixels smaller on the width, resulting in an offset number, not sure why.
   * using line-height works around it, as the background container is transparent so there's no resulting overflow.
   * sometimes the actual objekt image has a larger border by a few px (~12% width), this cannot account for that.
   */
  return (
    <Fragment>
      {showBand && bandImageUrl && (
        <img
          {...bandImageProps}
          src={bandImageUrl}
          className={cn(
            "pointer-events-none absolute top-0 left-0 h-full w-full object-cover opacity-0 transition-opacity",
            bandLoaded && "opacity-100",
          )}
          alt={m.objekt_band_image({ artist: collection.artist })}
        />
      )}

      <div className="@container absolute top-0 right-0 flex h-full w-[11%] items-center">
        <div
          className={cn(
            "flex items-center justify-center gap-2 font-semibold text-(--objekt-text-color) select-none [writing-mode:vertical-lr]",
            useCustomBand &&
              "my-auto h-[88.4%] w-full justify-between rounded-l-[31cqw] px-[50cqw]",
            showBand && useBackground && "bg-(--objekt-background-color)",
          )}
        >
          {showBand && (
            <Fragment>
              {useCustomBand && (
                <SidebarText type="name" className="font-bold">
                  {collection.member}
                </SidebarText>
              )}
              <SidebarText
                type="collection"
                className={cn(useCustomBand && "absolute top-1/2 -translate-y-1/2")}
              >
                <div className="flex items-center gap-2">
                  <span>{collection.collectionNo}</span>
                  {serial !== undefined && <span>{formatSerial(serial)}</span>}
                </div>
              </SidebarText>
              {artist !== undefined && <ArtistLogo artist={artist} />}
            </Fragment>
          )}
        </div>
      </div>
    </Fragment>
  );
}

type ObjektCardFaceProps = PropsWithClassName<{
  collection: Objekt.Collection;
  serial?: number;
  /** whether it's in the first screenful, which loads eagerly */
  priority?: boolean;
}>;

/**
 * An objekt's card face: the plain front image with the collection number
 * and serial down its band, which idntt art doesn't print, in the
 * collection's colours. The card around it gives it its shape and its
 * accessible name; past the first screenful an image loads as it nears the
 * viewport.
 */
export function ObjektCardFace({
  collection,
  serial,
  priority = false,
  className,
}: ObjektCardFaceProps) {
  return (
    <span
      aria-hidden
      style={{
        "--objekt-background-color": collection.backgroundColor,
        "--objekt-text-color": collection.textColor,
      }}
      className={cn("relative block", className)}
    >
      <img
        src={getObjektFrontImageUrl(collection, "xs")}
        alt=""
        width={291}
        height={450}
        decoding="async"
        fetchPriority={priority ? "high" : "auto"}
        loading={priority ? "eager" : "lazy"}
        className="w-full"
      />
      <ObjektSidebar collection={collection} serial={serial} />
    </span>
  );
}

type ObjektCountProps = PropsWithClassName<{
  count: number;
}>;

/**
 * How many copies or listings a card stands for, when there is more than one.
 */
export function ObjektCount({ count, className }: ObjektCountProps) {
  if (count <= 1) return null;

  return (
    <span
      className={cn("rounded-full bg-black px-2 py-px text-sm font-semibold text-white", className)}
    >
      {count}
    </span>
  );
}

/**
 * COSMO's tag for a Reprint Series copy, sized by the card its `@container` is the width of.
 */
export function ObjektReprintTag({ className, alt = "RS" }: PropsWithClassName<{ alt?: string }>) {
  return (
    <img
      src="/reprint-tag.png"
      alt={alt}
      className={cn("pointer-events-none aspect-5/4 w-[12cqi]", className)}
    />
  );
}

/**
 * The badge for a recently received copy, sized to sit beside ObjektReprintTag.
 */
export function ObjektNewIndicator({ className }: PropsWithClassName<{}>) {
  return (
    <span
      className={cn(
        "flex h-[clamp(0.75rem,8cqi,1.25rem)] w-fit items-center rounded-[3cqi] bg-violet-800/90 px-[clamp(0.1875rem,2cqi,0.375rem)] text-[clamp(0.5625rem,4.8cqi,0.6875rem)] leading-none font-semibold text-white lowercase",
        className,
      )}
    >
      {m.common_new()}
    </span>
  );
}

type ObjektGradientProps = ComponentProps<"div"> & {
  collection: Pick<Objekt.Collection, "class" | "backgroundColor" | "artist">;
  size?: { width: number; height: number };
};

/**
 * Wraps its children in a div with an ellipse gradient background derived from
 * the objekt. Certain class/artist combinations fade through custom multi-stop
 * gradients; others fade from the objekt's backgroundColor.
 */
export function ObjektGradient({
  collection,
  size,
  style,
  className,
  children,
  ...props
}: ObjektGradientProps) {
  const w = size?.width ?? 600;
  const h = size?.height ?? 400;
  const variantBg = getVariantGradient(collection);

  if (variantBg) {
    const mask = `radial-gradient(${w}px ${h}px at 50% 30%, rgba(0,0,0,0.4), transparent 70%)`;
    return (
      <div {...props} className={cn("relative isolate", className)} style={style}>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10"
          style={{
            background: variantBg,
            WebkitMaskImage: mask,
            maskImage: mask,
          }}
        />
        {children}
      </div>
    );
  }

  return (
    <div
      {...props}
      className={className}
      style={{
        ...style,
        background: `radial-gradient(${w}px ${h}px at 50% 30%, ${collection.backgroundColor}22, transparent 70%)`,
      }}
    >
      {children}
    </div>
  );
}

type ObjektRibbonProps = ComponentProps<"div"> & {
  collection: Pick<Objekt.Collection, "class" | "backgroundColor" | "artist">;
};

/**
 * Small ribbon sliver colored by the objekt. Certain class/artist combinations
 * get a custom gradient; others use their backgroundColor as a solid fill.
 */
export function ObjektRibbon({ collection, style, className, ...props }: ObjektRibbonProps) {
  const background = getVariantRibbon(collection) ?? collection.backgroundColor;

  return (
    <div
      {...props}
      className={cn("h-12 w-1.5 shrink-0 rounded-full", className)}
      style={{ ...style, background }}
    />
  );
}
