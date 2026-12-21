import { ListSerialPicker } from "@/components/lists/add-to-list";
import { OverlayIcon } from "@/components/objekt/overlay/corner-overlay";
import ListSheetItems from "@/components/objekt/overlay/list-sheet-items";
import {
  OverlaySheet,
  SheetCellButton,
  SheetHeader,
  SheetPane,
  SheetStatus,
  SheetStatusTick,
  SheetSwap,
  SheetTitle,
  SheetTrack,
} from "@/components/objekt/overlay/overlay-sheet";
import SelectToggleButton from "@/components/objekt/overlay/select-toggle-button";
import type { ListPick } from "@/hooks/use-add-collection-to-list";
import {
  collectionKey,
  useObjektSelection,
} from "@/hooks/use-objekt-selection";
import { useOverlaySheet } from "@/hooks/use-overlay-sheet";
import { useShareLink } from "@/hooks/use-share-link";
import { m } from "@/i18n/messages";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import type { ObjektList } from "@apollo/database/web/types";
import { IconPlaylistAdd, IconShare, IconX } from "@tabler/icons-react";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";

type TopOverlayProps = {
  collection: Objekt.Collection;
  objektLists: ObjektList[];
};

/**
 * The top-left corner of a collection's card on the index: select it, add it to a list, or copy
 * its link. The lists unfold under the corner, and a copied link is confirmed in it.
 */
export function TopOverlay({ collection, objektLists }: TopOverlayProps) {
  const sheet = useOverlaySheet();
  const { copied, share, shareRef } = useShareLink(collection.slug);
  const [pick, setPick] = useState<ListPick>();
  const isSelected = useObjektSelection(
    useShallow((state) => state.isSelected(collectionKey(collection.slug))),
  );
  const select = useObjektSelection((state) => state.select);

  // the two actions fold away while the corner is showing something else
  const isBusy = copied || sheet.isOpen;

  return (
    <>
      <OverlaySheet
        {...sheet.rootProps}
        state={copied ? "bar" : sheet.isOpen ? "pane" : "closed"}
        cells={3}
      >
        <SheetHeader {...sheet.headerProps}>
          <SheetStatusTick shown={copied}>
            <SelectToggleButton
              isSelected={isSelected}
              onClick={() => select({ type: "collection", collection })}
            />
          </SheetStatusTick>
          <SheetSwap
            className="min-w-0 flex-1 transition-opacity group-data-[state=closed]/sheet:opacity-0"
            swapped={copied}
            first={
              <SheetTitle
                wide={m.objekt_overlay_add_to_list()}
                narrow={m.list_lists()}
              />
            }
            second={
              <SheetStatus
                text={copied ? m.objekt_overlay_link_copied() : undefined}
              />
            }
          />
          <SheetCellButton
            {...sheet.handleProps}
            data-sheet-focus
            folded={isBusy}
            aria-label={m.objekt_overlay_add_to_list()}
          >
            <OverlayIcon icon={IconPlaylistAdd} />
          </SheetCellButton>
          <SheetCellButton
            ref={shareRef}
            folded={isBusy}
            aria-label={m.objekt_overlay_copy_link()}
            onClick={share}
          >
            <OverlayIcon icon={IconShare} />
          </SheetCellButton>
          <SheetCellButton
            data-sheet-focus
            folded={!sheet.isOpen}
            aria-label={m.common_close()}
            onClick={sheet.close}
          >
            <OverlayIcon icon={IconX} />
          </SheetCellButton>
        </SheetHeader>

        {sheet.armed && (
          <SheetTrack>
            <SheetPane side="root" active={sheet.isOpen} className="pb-1">
              <ListSheetItems
                // a row left on its tick takes another add once the sheet reopens
                key={sheet.openings}
                collection={collection}
                lists={objektLists}
                onDone={sheet.closeSoon}
                onPick={(next) => {
                  sheet.close();
                  setPick(next);
                }}
              />
            </SheetPane>
          </SheetTrack>
        )}
      </OverlaySheet>

      <ListSerialPicker
        pick={pick}
        collection={collection}
        onClose={() => setPick(undefined)}
      />
    </>
  );
}

/**
 * The corner for someone signed out, who can't select or list a collection but can still copy
 * its link.
 */
export function ShareOverlay({
  collection,
}: {
  collection: Objekt.Collection;
}) {
  const { copied, share, shareRef } = useShareLink(collection.slug);

  return (
    <OverlaySheet state={copied ? "bar" : "closed"} cells={1}>
      <SheetHeader>
        <SheetStatusTick shown={copied} />
        <SheetStatus
          className="flex-1"
          text={copied ? m.objekt_overlay_link_copied() : undefined}
        />
        <SheetCellButton
          ref={shareRef}
          folded={copied}
          aria-label={m.objekt_overlay_copy_link()}
          onClick={share}
        >
          <OverlayIcon icon={IconShare} />
        </SheetCellButton>
      </SheetHeader>
    </OverlaySheet>
  );
}
