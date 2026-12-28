import BatchAddToList from "@/components/lists/batch-add-to-list";
import SelectionBar from "@/components/selection-bar";
import SelectionPopover from "@/components/selection-popover";
import { useObjektSelection } from "@/hooks/use-objekt-selection";
import type { ObjektList } from "@apollo/database/web/types";

type Props = {
  objektLists: ObjektList[];
};

/**
 * The bar for the objekt selection, whose actions add the selected objekts to a list.
 */
export default function BatchSelectionActions({ objektLists }: Props) {
  const selected = useObjektSelection((state) => state.selected);
  const remove = useObjektSelection((state) => state.remove);
  const reset = useObjektSelection((state) => state.reset);

  return (
    <SelectionBar count={selected.size} onClear={reset}>
      <BatchAddToList lists={objektLists} />

      <SelectionPopover
        items={Array.from(selected, ([key, s]) => ({
          key,
          collection: s.collection,
          serial: s.type === "token" ? s.token.serial : undefined,
        }))}
        onRemove={remove}
      />
    </SelectionBar>
  );
}
