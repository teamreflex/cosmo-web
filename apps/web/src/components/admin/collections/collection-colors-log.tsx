import SelectionBarPopover from "@/components/selection-bar-popover";
import SelectionRow from "@/components/selection-row";
import { m } from "@/i18n/messages";
import {
  type CollectionColorChange,
  collectionColorChangeSchema,
} from "@/lib/universal/schema/collections";
import type { Collection } from "@apollo/database/indexer/types";
import { IconArrowRight, IconFileDiff } from "@tabler/icons-react";
import { type Control, useWatch } from "react-hook-form";

type Props = {
  control: Control<CollectionColorChange>;
  collections: Collection[];
};

/**
 * Popover listing what applying the bulk edit would change, with each color before and after.
 */
export default function CollectionColorsLog(props: Props) {
  return (
    <SelectionBarPopover label={m.admin_collection_colors_pending()} icon={<IconFileDiff />}>
      <PendingChanges {...props} />
    </SelectionBarPopover>
  );
}

function PendingChanges({ control, collections }: Props) {
  const values = useWatch({ control });
  const change = collectionColorChangeSchema.safeParse(values);
  const pending = change.success
    ? collections
        .map((collection) => ({
          collection,
          from: collection[change.data.field],
          to: change.data.color,
        }))
        .filter(({ from, to }) => from.toLowerCase() !== to.toLowerCase())
    : [];

  if (pending.length === 0) {
    return (
      <p className="p-3 text-center text-sm text-muted-foreground">
        {m.admin_collection_colors_pending_empty()}
      </p>
    );
  }

  return (
    <ul className="flex flex-col">
      {pending.map(({ collection, from, to }) => (
        <SelectionRow
          key={collection.id}
          collection={collection}
          detail={
            <span className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
              <ColorDot color={from} />
              {from}
              <IconArrowRight className="size-3" />
              <ColorDot color={to} />
              <span className="text-foreground">{to}</span>
            </span>
          }
        />
      ))}
    </ul>
  );
}

function ColorDot({ color }: { color: string }) {
  return (
    <span
      className="size-2.5 shrink-0 rounded-full border border-foreground/40"
      style={{ backgroundColor: color }}
    />
  );
}
