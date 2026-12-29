import type { PickerMode } from "@/components/lists/batch-serial-picker-dialog";
import { type AddResult, useAddToList } from "@/hooks/use-add-to-list";
import {
  $addObjektsToHaveList,
  $addObjektsToList,
  $addObjektsToWantList,
} from "@/lib/functions/list-entries";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import type { ObjektList } from "@apollo/database/web/types";

/** A list waiting on the serial picker, and what the picker adds to it. */
export type ListPick = { list: ObjektList } & PickerMode;

export type AddCollectionToListOptions = {
  list: ObjektList;
  collection: Objekt.Collection;
  /** the copy a have list takes; without one the serial picker asks for it */
  tokenId?: number;
  /** an add landed */
  onDone: () => void;
  /** the list needs serials picked, which the host's `ListSerialPicker` does */
  onPick: (pick: ListPick) => void;
};

/**
 * What a row for one of the viewer's lists does: `add` puts the collection on the list the way
 * the list's type takes it, or hands off to the serial picker.
 */
export function useAddCollectionToList({
  list,
  collection,
  tokenId,
  onDone,
  onPick,
}: AddCollectionToListOptions) {
  const mutation = useAddToList(
    { list, collectionName: collection.collectionId, onDone },
    (send: () => Promise<AddResult>) => send(),
  );

  function add() {
    switch (list.type) {
      case "regular":
        mutation.mutate(() =>
          $addObjektsToList({
            data: { objektListId: list.id, slugs: [collection.slug] },
          }),
        );
        return;
      case "want":
        mutation.mutate(() =>
          $addObjektsToWantList({
            data: {
              objektListId: list.id,
              objekts: [{ slug: collection.slug }],
            },
          }),
        );
        return;
      case "have":
        if (tokenId === undefined) {
          onPick({ list, mode: "have" });
          return;
        }
        mutation.mutate(() =>
          $addObjektsToHaveList({
            data: {
              objektListId: list.id,
              objekts: [{ tokenId: String(tokenId) }],
            },
          }),
        );
        return;
      case "sale":
        // objekt_lists_currency_type_chk gives every sale list a currency
        if (list.currency !== null) {
          onPick({ list, mode: "sale", currency: list.currency });
        }
        return;
      default:
        list.type satisfies never;
    }
  }

  return {
    add,
    isPending: mutation.isPending,
    /** the add landed */
    isDone: mutation.isSuccess,
    /** `add` hands off to the serial picker instead of adding */
    opensPicker: list.type === "sale" || (list.type === "have" && tokenId === undefined),
  };
}
