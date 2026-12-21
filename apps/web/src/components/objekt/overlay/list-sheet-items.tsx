import {
  type AddCollectionToListOptions,
  useAddCollectionToList,
} from "@/hooks/use-add-collection-to-list";
import { m } from "@/i18n/messages";
import type { ObjektList } from "@apollo/database/web/types";
import { SheetItem, SheetNote } from "./overlay-sheet";

type Props = Omit<AddCollectionToListOptions, "list"> & {
  lists: ObjektList[];
};

/**
 * The viewer's lists as the items of an overlay sheet's pane.
 */
export default function ListSheetItems({ lists, ...options }: Props) {
  if (lists.length === 0) {
    return <SheetNote>{m.list_zero_lists_available()}</SheetNote>;
  }

  return lists.map((list) => (
    <ListSheetItem key={list.id} list={list} {...options} />
  ));
}

function ListSheetItem(props: AddCollectionToListOptions) {
  const { list } = props;
  const { add, isPending, isDone, opensPicker } = useAddCollectionToList(props);

  return (
    <SheetItem
      label={list.name}
      aria-label={m.list_add_to_list_named({ listName: list.name })}
      badge={
        list.type === "have"
          ? m.list_type_have()
          : list.type === "want"
            ? m.list_type_want()
            : (list.currency ?? undefined)
      }
      status={
        isPending
          ? "pending"
          : isDone
            ? "done"
            : opensPicker
              ? "leaves"
              : "idle"
      }
      onClick={() => {
        if (!isPending && !isDone) add();
      }}
    />
  );
}
