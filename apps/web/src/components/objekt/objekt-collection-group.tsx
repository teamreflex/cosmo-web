import { useImageLoaded } from "@/hooks/use-image-loaded";
import { useMetadataDialog } from "@/hooks/use-metadata-dialog";
import { useMouseHover } from "@/hooks/use-mouse-hover";
import { useObjektImage } from "@/hooks/use-objekt-image";
import { tokenKey, useObjektSelection } from "@/hooks/use-objekt-selection";
import { m } from "@/i18n/messages";
import { getObjektFrontImageUrl } from "@/lib/client/objekt-util";
import { objektQuery } from "@/lib/queries/objekt-queries";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import { cn } from "@/lib/utils";
import { IconInfoCircle } from "@tabler/icons-react";
import { useQueryClient } from "@tanstack/react-query";
import { Suspense, use, useMemo, useState } from "react";
import { browser, flushSync } from "react-dom";
import { useShallow } from "zustand/react/shallow";
import { ObjektCount, ObjektNewIndicator, ObjektReprintTag, ObjektSidebar } from "./common";
import DetailContent from "./detail/detail-content";
import DetailDialog from "./detail/detail-dialog";
import ObjektReprintFrame from "./objekt-reprint-frame";
import { CornerOverlay, OverlayIcon, OverlayIconButton } from "./overlay/corner-overlay";

interface Props {
  group: Objekt.Group;
  gridColumns: number;
  showLocked: boolean;
  priority?: boolean;
}

export default function GroupedObjekt({ group, showLocked, priority = false }: Props) {
  const hasSelected = useObjektSelection(
    useShallow((state) => state.hasSelected(group.objekts.map((o) => tokenKey(o.tokenId)))),
  );

  const lastAcquiredAt = Math.max(...group.objekts.map((o) => new Date(o.acquiredAt).getTime()));

  return (
    <Detail
      group={group}
      showLocked={showLocked}
      hasSelected={hasSelected}
      lastAcquiredAt={lastAcquiredAt}
      priority={priority}
    />
  );
}

type DetailProps = {
  group: Objekt.Group;
  showLocked: boolean;
  hasSelected: boolean;
  /** when the most recent copy in the group was received, in ms */
  lastAcquiredAt: number;
  priority: boolean;
};

function Detail({
  group: { collection, objekts },
  showLocked,
  hasSelected,
  lastAcquiredAt,
  priority,
}: DetailProps) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  const tokens = useMemo(
    () => objekts.filter((o) => (o.nonTransferableReason ? showLocked : true)),
    [objekts, showLocked],
  );
  // one reprint marks the whole stack, as in COSMO
  const isReprint = objekts.some((o) => o.isReprint);

  return (
    <>
      <RootObjekt
        collection={collection}
        isReprint={isReprint}
        count={objekts.length}
        hasSelected={hasSelected}
        lastAcquiredAt={lastAcquiredAt}
        onIntent={() => setMounted(true)}
        onClick={() => {
          // a click with no hover before it still mounts the dialog closed, so its enter transition runs
          flushSync(() => setMounted(true));
          setOpen(true);
        }}
        priority={priority}
      />

      {mounted && (
        <DetailDialog
          title={collection.collectionId}
          description={m.objekt_group_select()}
          open={open}
          onOpenChange={setOpen}
        >
          <DetailContent collection={collection} tokens={tokens} isReprint={isReprint} />
        </DetailDialog>
      )}
    </>
  );
}

type RootObjektProps = {
  collection: Objekt.Collection;
  isReprint: boolean;
  count: number;
  hasSelected: boolean;
  /** when the most recent copy in the group was received, in ms */
  lastAcquiredAt: number;
  /** the pointer reached the card, so the detail dialog should get ready */
  onIntent: () => void;
  onClick: () => void;
  priority?: boolean;
};

function RootObjekt({
  collection,
  isReprint,
  count,
  hasSelected,
  lastAcquiredAt,
  onIntent,
  onClick,
  priority = false,
}: RootObjektProps) {
  // a priority image skips the fade, so it paints before hydration
  const { isLoaded, checkDecoded, onLoad } = useImageLoaded(priority);

  const imageProps = useObjektImage(collection);
  const { preload } = useMetadataDialog();
  const { isHovered, hoverHandlers } = useMouseHover();

  function prefetch() {
    // warm the sheet and the image it shows, and mount the detail dialog
    onIntent();
    preload();
    const img = new Image();
    img.src = getObjektFrontImageUrl(collection, "grid");
  }

  const overlay = (
    <>
      <ObjektSidebar collection={collection} />
      <RootObjektOverlay
        collection={collection}
        isReprint={isReprint}
        count={count}
        lastAcquiredAt={lastAcquiredAt}
      />
    </>
  );

  return (
    <div className="@container">
      <div
        role="button"
        {...(isReprint && hoverHandlers)}
        style={{
          "--objekt-background-color": collection.backgroundColor,
          "--objekt-text-color": collection.textColor,
        }}
        className={cn(
          "group/objekt relative aspect-photocard touch-manipulation overflow-hidden rounded-photocard bg-secondary outline outline-transparent transition-[transform,translate,box-shadow,outline-color] duration-200 ease-out hover:-translate-y-0.5 hover:shadow-lg hover:outline-(--objekt-background-color)",
          // the reprint effect draws past the card, with an outline of its own
          isHovered && "overflow-visible hover:outline-transparent",
          hasSelected && "outline-2 outline-foreground hover:outline-foreground",
        )}
      >
        <img
          ref={checkDecoded}
          onPointerOver={prefetch}
          onLoad={onLoad}
          onClick={onClick}
          className={cn(
            "w-full rounded-photocard transition-opacity",
            isLoaded === false && "opacity-0",
          )}
          {...imageProps}
          width={291}
          height={450}
          alt={collection.collectionId}
          decoding="async"
          fetchPriority={priority ? "high" : "auto"}
        />

        {isReprint ? (
          <ObjektReprintFrame collection={collection} isHovered={isHovered}>
            {overlay}
          </ObjektReprintFrame>
        ) : (
          overlay
        )}
      </div>
    </div>
  );
}

type RootObjektOverlayProps = {
  collection: Objekt.Collection;
  isReprint: boolean;
  count: number;
  /** when the most recent copy in the group was received, in ms */
  lastAcquiredAt: number;
};

function RootObjektOverlay({
  collection,
  isReprint,
  count,
  lastAcquiredAt,
}: RootObjektOverlayProps) {
  const { open } = useMetadataDialog();
  const queryClient = useQueryClient();

  function handleClick() {
    queryClient.setQueryData(objektQuery(collection.slug).queryKey, collection);
    open(collection.slug, { isReprint });
  }

  return (
    <div className="contents">
      <CornerOverlay
        corner="bottom-left"
        variant="panel"
        className="isolate flex size-overlay-bar gap-2"
      >
        {/* hit area matches the container padding so the whole chip is clickable */}
        <OverlayIconButton
          className="z-50 -m-overlay-pad place-self-end p-overlay-pad"
          onClick={handleClick}
          aria-label={m.aria_collection_info()}
        >
          <OverlayIcon icon={IconInfoCircle} />
        </OverlayIconButton>
      </CornerOverlay>

      <div className="pointer-events-none absolute bottom-0 left-[calc(var(--spacing-overlay-bar)+0.25rem)] flex h-overlay-bar items-center">
        <ObjektCount count={count} />
      </div>

      <div className="absolute top-1 left-1 flex items-center gap-1 sm:top-2 sm:left-2">
        <Suspense fallback={null}>
          <GroupNewIndicator lastAcquiredAt={lastAcquiredAt} />
        </Suspense>
        {isReprint && <ObjektReprintTag />}
      </div>
    </div>
  );
}

/**
 * The new badge, shown when a copy in the group was received in the last
 * day. That depends on the current time, which the server's clock can
 * disagree with, so only the browser renders it.
 */
function GroupNewIndicator(props: { lastAcquiredAt: number }) {
  use(browser("Whether a group is new depends on the viewer's clock."));
  // capture mount time once rather than reading Date.now() during render
  const [now] = useState(() => Date.now());

  return now - props.lastAcquiredAt < 24 * 60 * 60 * 1000 && <ObjektNewIndicator />;
}
