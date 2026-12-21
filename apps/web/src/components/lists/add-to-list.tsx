import {
  OverlayIcon,
  OverlayIconButton,
} from "@/components/objekt/overlay/corner-overlay";
import {
  type AddCollectionToListOptions,
  type ListPick,
  useAddCollectionToList,
} from "@/hooks/use-add-collection-to-list";
import { m } from "@/i18n/messages";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import type { ObjektList } from "@apollo/database/web/types";
import { IconPlaylistAdd } from "@tabler/icons-react";
import { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { ScrollArea } from "../ui/scroll-area";
import BatchSerialPickerDialog from "./batch-serial-picker-dialog";
import ListItemShell from "./list-item-shell";

type AddToListProps = {
  collection: Objekt.Collection;
  lists: ObjektList[];
  tokenId?: number;
};

export default function AddToList({
  collection,
  lists,
  tokenId,
}: AddToListProps) {
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<ListPick>();
  const collectionName = collection.collectionId;

  return (
    <>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger
          render={
            <OverlayIconButton
              className="outline-hidden"
              aria-label={m.list_select_to_add({
                collectionId: collectionName,
              })}
            />
          }
        >
          <OverlayIcon icon={IconPlaylistAdd} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-fit">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{collectionName}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {lists.length === 0 && (
              <DropdownMenuItem className="group truncate text-sm">
                {m.list_zero_lists_available()}
              </DropdownMenuItem>
            )}

            <ScrollArea className="flex max-h-44 flex-col">
              {lists.map((list) => (
                <ListMenuItem
                  key={list.id}
                  list={list}
                  collection={collection}
                  tokenId={tokenId}
                  onDone={() => setOpen(false)}
                  onPick={(next) => {
                    setOpen(false);
                    setPick(next);
                  }}
                />
              ))}
            </ScrollArea>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      <ListSerialPicker
        pick={pick}
        collection={collection}
        onClose={() => setPick(undefined)}
      />
    </>
  );
}

function ListMenuItem(props: AddCollectionToListOptions) {
  const { add, isPending } = useAddCollectionToList(props);

  return (
    <ListItemShell list={props.list} isPending={isPending} onClick={add} />
  );
}

type ListSerialPickerProps = {
  pick: ListPick | undefined;
  collection: Objekt.Collection;
  onClose: () => void;
};

/**
 * The serial picker a have or sale list asks for. It sits beside whatever holds the rows, so
 * closing that doesn't take the picker with it.
 */
export function ListSerialPicker({
  pick,
  collection,
  onClose,
}: ListSerialPickerProps) {
  if (pick === undefined) return null;

  return (
    <BatchSerialPickerDialog
      {...pick}
      open={true}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`${pick.mode === "sale" ? m.list_add_to_sale_list() : m.list_picker_select_serials()} — ${collection.collectionId}`}
      collection={collection}
    />
  );
}
