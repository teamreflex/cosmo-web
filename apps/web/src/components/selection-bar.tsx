import { Button } from "@/components/ui/button";
import { m } from "@/i18n/messages";
import { IconReload } from "@tabler/icons-react";
import { type ReactNode, useState } from "react";

type Props = {
  count: number;
  onClear: () => void;
  children: ReactNode;
};

/**
 * Floating bar at the bottom center of the viewport, faded in while anything is selected.
 * Its children are the actions for the selection, between the count and the clear button.
 */
export default function SelectionBar({ count, onClear, children }: Props) {
  // the bar keeps showing the last count while it fades out
  const [shownCount, setShownCount] = useState(count);
  if (count > 0 && count !== shownCount) {
    setShownCount(count);
  }
  const open = count > 0;

  return (
    <div
      inert={!open}
      data-closed={open ? undefined : ""}
      className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4 transition-[opacity,translate] duration-200 ease-out data-closed:translate-y-2 data-closed:opacity-0"
    >
      <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-4xl border bg-background/95 px-3 py-2 shadow-lg backdrop-blur">
        <span className="px-1 text-sm font-medium tabular-nums">
          {m.batch_selected_count({ count: shownCount })}
        </span>

        {children}

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onClear}
          aria-label={m.batch_clear_selection()}
        >
          <IconReload />
        </Button>
      </div>
    </div>
  );
}
