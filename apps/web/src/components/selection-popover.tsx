import SelectionBarPopover from "@/components/selection-bar-popover";
import SelectionRow from "@/components/selection-row";
import { m } from "@/i18n/messages";
import { formatSerial } from "@apollo/util";
import { IconX } from "@tabler/icons-react";
import type { ComponentProps, ReactNode } from "react";

type SelectionItem = {
  key: string;
  collection: ComponentProps<typeof SelectionRow>["collection"];
  serial?: number;
};

type Props = {
  items: SelectionItem[];
  onRemove: (key: string) => void;
  icon?: ReactNode;
};

/**
 * Previews what is selected in a `SelectionBar` and lets the user drop individual items from it.
 */
export default function SelectionPopover({ items, onRemove, icon }: Props) {
  return (
    <SelectionBarPopover label={m.batch_show_selection()} icon={icon}>
      <ul className="flex flex-col">
        {items.map(({ key, collection, serial }) => (
          <SelectionRow
            key={key}
            collection={collection}
            detail={
              serial !== undefined && (
                <span className="font-mono text-xxs text-muted-foreground tabular-nums">
                  {formatSerial(serial)}
                </span>
              )
            }
          >
            <button
              type="button"
              onClick={() => onRemove(key)}
              aria-label={m.batch_remove_from_selection()}
              className="shrink-0 text-muted-foreground transition-colors hover:text-foreground"
            >
              <IconX className="size-4" />
            </button>
          </SelectionRow>
        ))}
      </ul>
    </SelectionBarPopover>
  );
}
