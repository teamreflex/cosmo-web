import { ListSerialPicker } from "@/components/lists/add-to-list";
import type { ListPick } from "@/hooks/use-add-collection-to-list";
import { useToggleObjektLock } from "@/hooks/use-objekt-lock";
import { type PinTarget, useToggleObjektPin } from "@/hooks/use-objekt-pin";
import { tokenKey, useObjektSelection } from "@/hooks/use-objekt-selection";
import { useOverlaySheet } from "@/hooks/use-overlay-sheet";
import { useObjektLists } from "@/hooks/use-user-state";
import { m } from "@/i18n/messages";
import { reasonLabel, unsendableReason } from "@/lib/client/objekt-util";
import { binderMenuQuery } from "@/lib/queries/binders";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import { cn } from "@/lib/utils";
import { formatSerial } from "@apollo/util";
import {
  IconChevronLeft,
  IconLock,
  IconLockOpen,
  IconMailOff,
  IconNotebook,
  IconPin,
  IconPinnedOff,
  IconPlaylistAdd,
} from "@tabler/icons-react";
import { noop, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import BinderSheetItems from "./binder-sheet-items";
import { OverlayIcon } from "./corner-overlay";
import ListSheetItems from "./list-sheet-items";
import {
  OverlaySheet,
  SheetCaption,
  SheetCellButton,
  type SheetFact,
  SheetHandle,
  SheetHeader,
  SheetPane,
  SheetRow,
  SheetSwap,
  SheetTitle,
  SheetTrack,
} from "./overlay-sheet";
import SelectToggleButton from "./select-toggle-button";

type Props = {
  collection: Objekt.Collection;
  token: Objekt.Token;
  isLocked: boolean;
  isPinned: boolean;
};

type Pane = "list" | "binder";

/**
 * What the owner can do with one of their objekts, in the card's corner. Closed, it is the select
 * tick and what is true of the objekt. Open, it lists the actions, and lists and binders push in
 * over them.
 */
export default function ActionSheet({
  collection,
  token,
  isLocked,
  isPinned,
}: Props) {
  const sheet = useOverlaySheet<Pane>();
  const isSelected = useObjektSelection(
    useShallow((state) => state.isSelected(tokenKey(token.tokenId))),
  );
  const select = useObjektSelection((state) => state.select);

  const reason = unsendableReason(token);
  const facts: SheetFact[] = [];
  if (isPinned) {
    facts.push({
      key: "pinned",
      icon: IconPin,
      label: m.objekt_overlay_pinned(),
    });
  }
  if (reason !== undefined) {
    facts.push({ key: reason, icon: IconMailOff, label: reasonLabel(reason) });
  } else if (isLocked) {
    facts.push({ key: "locked", icon: IconLock, label: m.common_locked() });
  }

  // a closed sheet is back to its tick, while its panes stay put until it next opens
  const showsPushed = sheet.isOpen && sheet.isPushed;

  return (
    <OverlaySheet
      {...sheet.rootProps}
      state={sheet.isOpen ? "pane" : "closed"}
      pushed={sheet.isPushed}
      cells={2}
      facts={facts.length}
    >
      <SheetHeader {...sheet.headerProps}>
        <SheetSwap
          className="w-overlay-cell shrink-0"
          swapped={showsPushed}
          first={
            <SelectToggleButton
              isSelected={isSelected}
              onClick={() => select({ type: "token", collection, token })}
            />
          }
          second={
            <SheetCellButton
              data-sheet-focus
              aria-label={m.common_back()}
              onClick={sheet.pop}
            >
              <OverlayIcon icon={IconChevronLeft} />
            </SheetCellButton>
          }
        />
        <SheetSwap
          className="min-w-0 flex-1 transition-opacity group-data-[state=closed]/sheet:opacity-0"
          swapped={showsPushed}
          first={
            <SheetTitle
              wide={`${collection.collectionNo} ${formatSerial(token.serial)}`}
              narrow={collection.collectionNo}
            />
          }
          second={
            sheet.pane === "binder" ? (
              <SheetTitle
                wide={m.objekt_overlay_add_to_binder()}
                narrow={m.binder_binders()}
              />
            ) : (
              <SheetTitle
                wide={m.objekt_overlay_add_to_list()}
                narrow={m.list_lists()}
              />
            )
          }
        />
        <SheetHandle
          {...sheet.handleProps}
          data-sheet-focus
          open={sheet.isOpen}
          facts={facts}
          label={sheet.isOpen ? m.common_close() : m.objekt_overlay_actions()}
        />
      </SheetHeader>

      {sheet.armed && (
        <ActionSheetBody
          collection={collection}
          token={token}
          isLocked={isLocked}
          isPinned={isPinned}
          isOpen={sheet.isOpen}
          isPushed={sheet.isPushed}
          pane={sheet.pane}
          onPush={sheet.push}
          onClose={sheet.close}
          onDone={sheet.closeSoon}
        />
      )}
    </OverlaySheet>
  );
}

type BodyProps = Props & {
  isOpen: boolean;
  /** whether a pane is pushed over the actions */
  isPushed: boolean;
  /** the pushed pane to render, which outlives `isPushed` while it slides away */
  pane: Pane | null;
  onPush: (pane: Pane) => void;
  onClose: () => void;
  /** an add landed */
  onDone: () => void;
};

/**
 * The sheet's panes, mounted once the sheet is first wanted so a grid of closed chips stays cheap.
 */
function ActionSheetBody({
  collection,
  token,
  isLocked,
  isPinned,
  isOpen,
  isPushed,
  pane,
  onPush,
  onClose,
  onDone,
}: BodyProps) {
  const queryClient = useQueryClient();
  const lists = useObjektLists();
  const [pick, setPick] = useState<ListPick>();
  const reason = unsendableReason(token);

  // the binders are usually there by the time their pane has slid in
  function warmBinders() {
    void queryClient.query(binderMenuQuery(token.tokenId)).catch(noop);
  }

  return (
    <>
      <SheetTrack>
        <SheetPane
          side="root"
          active={isOpen && !isPushed}
          className="grid grid-cols-2 @card-wide:grid-cols-1 @card-wide:pb-1"
        >
          <PinRow
            collectionId={collection.collectionId}
            tokenId={token.tokenId}
            isPinned={isPinned}
          />
          {reason === undefined && (
            <LockRow tokenId={token.tokenId} isLocked={isLocked} />
          )}
          <SheetRow
            icon={IconPlaylistAdd}
            label={m.objekt_overlay_add_to_list()}
            short={m.list_lists()}
            pushes
            onClick={() => onPush("list")}
          />
          <SheetRow
            icon={IconNotebook}
            label={m.objekt_overlay_add_to_binder()}
            short={m.binder_binders()}
            pushes
            // without a lock beside the pin, the grid of a narrow card has an odd cell to fill
            className={cn(
              reason !== undefined && "col-span-2 @card-wide:col-span-1",
            )}
            onPointerEnter={warmBinders}
            onFocus={warmBinders}
            onClick={() => onPush("binder")}
          />
          {reason !== undefined && (
            <SheetCaption icon={IconMailOff}>
              {reasonLabel(reason)}
            </SheetCaption>
          )}
        </SheetPane>

        <SheetPane side="pushed" active={isOpen && isPushed} className="pb-1">
          {pane === "list" && (
            <ListSheetItems
              collection={collection}
              lists={lists}
              tokenId={token.tokenId}
              onDone={onDone}
              onPick={(next) => {
                onClose();
                setPick(next);
              }}
            />
          )}
          {pane === "binder" && (
            <BinderSheetItems
              collectionName={collection.collectionId}
              tokenId={token.tokenId}
              onDone={onDone}
              onLeave={onClose}
            />
          )}
        </SheetPane>
      </SheetTrack>

      <ListSerialPicker
        pick={pick}
        collection={collection}
        onClose={() => setPick(undefined)}
      />
    </>
  );
}

function PinRow(props: PinTarget) {
  const { isPending, toggle } = useToggleObjektPin(props);

  return (
    <SheetRow
      icon={props.isPinned ? IconPinnedOff : IconPin}
      label={props.isPinned ? m.objekt_overlay_unpin() : m.objekt_overlay_pin()}
      pressed={props.isPinned}
      pending={isPending}
      onClick={toggle}
    />
  );
}

function LockRow(props: { tokenId: number; isLocked: boolean }) {
  const { isPending, toggle } = useToggleObjektLock(
    props.tokenId,
    props.isLocked,
  );

  return (
    <SheetRow
      icon={props.isLocked ? IconLock : IconLockOpen}
      label={
        props.isLocked ? m.objekt_overlay_unlock() : m.objekt_overlay_lock()
      }
      pressed={props.isLocked}
      pending={isPending}
      onClick={toggle}
    />
  );
}
