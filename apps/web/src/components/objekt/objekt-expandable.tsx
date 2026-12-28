import { useImageLoaded } from "@/hooks/use-image-loaded";
import { useMetadataDialog } from "@/hooks/use-metadata-dialog";
import { useMouseHover } from "@/hooks/use-mouse-hover";
import { useObjektImage } from "@/hooks/use-objekt-image";
import { useObjektSelection } from "@/hooks/use-objekt-selection";
import { m } from "@/i18n/messages";
import { getObjektFrontImageUrl } from "@/lib/client/objekt-util";
import { objektMetadataQuery, objektQuery } from "@/lib/queries/objekt-queries";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import { cn } from "@/lib/utils";
import { noop, useQueryClient } from "@tanstack/react-query";
import type { PropsWithChildren } from "react";
import { useShallow } from "zustand/react/shallow";
import ObjektReprintFrame from "./objekt-reprint-frame";

type Props = PropsWithChildren<{
  collection: Objekt.Collection;
  /** whether this copy is a Reprint Series one, which marks it here and in the dialog */
  isReprint?: boolean;
  selectionKey?: string;
  setActive?: (slug: string | undefined) => void;
  onClick?: () => void;
  priority?: boolean;
  eager?: boolean;
  className?: string;
}>;

/**
 * Displays the front of an objekt and opens the shared MetadataDialog on
 * click, unless the caller supplies its own click handler.
 */
export default function ExpandableObjekt({
  children,
  selectionKey,
  collection,
  isReprint = false,
  setActive,
  onClick,
  priority = false,
  eager = false,
  className,
}: Props) {
  const isSelected = useObjektSelection(
    useShallow((state) => (selectionKey === undefined ? false : state.isSelected(selectionKey))),
  );

  const { isHovered, hoverHandlers } = useMouseHover();

  return (
    <div className="@container">
      <div
        {...(isReprint && hoverHandlers)}
        style={{
          "--objekt-background-color": collection.backgroundColor,
          "--objekt-text-color": collection.textColor,
        }}
        className={cn(
          "group/objekt relative aspect-photocard touch-manipulation overflow-hidden rounded-photocard bg-secondary outline outline-transparent transition-[transform,translate,box-shadow,outline-color] duration-200 ease-out hover:-translate-y-0.5 hover:shadow-lg hover:outline-(--objekt-background-color)",
          // the reprint effect draws past the card, with an outline of its own
          isHovered && "overflow-visible hover:outline-transparent",
          isSelected && "outline-2 outline-foreground hover:outline-foreground",
          className,
        )}
      >
        <FrontImage
          collection={collection}
          isReprint={isReprint}
          setActive={setActive}
          onClick={onClick}
          priority={priority}
          eager={eager}
        />

        {isReprint ? (
          <ObjektReprintFrame collection={collection} isHovered={isHovered}>
            {children}
          </ObjektReprintFrame>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

type FrontImageProps = {
  collection: Objekt.Collection;
  isReprint: boolean;
  setActive?: (slug: string | undefined) => void;
  onClick?: () => void;
  priority: boolean;
  eager: boolean;
};

function FrontImage(props: FrontImageProps) {
  // a priority image skips the fade, so it paints before hydration
  const { isLoaded, checkDecoded, onLoad } = useImageLoaded(props.eager || props.priority);
  const queryClient = useQueryClient();
  const { open, preload } = useMetadataDialog();

  const imageProps = useObjektImage(props.collection);

  function prefetch() {
    // warm the image the detail sheet shows, and the sheet when a click opens it
    const img = new Image();
    img.src = getObjektFrontImageUrl(props.collection, "grid");
    if (props.onClick === undefined) {
      preload();
    }
  }

  function handleClick() {
    if (props.onClick) {
      props.onClick();
      return;
    }

    // populate the query cache so the dialog skips its initial fetch, and
    // start the metadata request now rather than after the dialog mounts
    queryClient.setQueryData(objektQuery(props.collection.slug).queryKey, props.collection);
    void queryClient.query(objektMetadataQuery(props.collection.slug)).catch(noop);

    if (props.setActive) {
      // URL routing mode: update URL, let RoutedExpandableObjekt sync the dialog
      props.setActive(props.collection.slug);
    } else {
      open(props.collection.slug, { isReprint: props.isReprint });
    }
  }

  return (
    <img
      ref={checkDecoded}
      role="button"
      aria-label={m.aria_view_objekt()}
      onMouseOver={prefetch}
      onLoad={onLoad}
      onClick={handleClick}
      className={cn(
        "w-full rounded-photocard transition-opacity",
        isLoaded === false && "opacity-0",
      )}
      {...imageProps}
      width={291}
      height={450}
      alt={props.collection.collectionId}
      decoding="async"
      fetchPriority={props.priority ? "high" : "auto"}
    />
  );
}
