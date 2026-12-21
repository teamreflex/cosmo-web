import { m } from "@/i18n/messages";
import { cn } from "@/lib/utils";
import { IconSquare, IconSquareCheckFilled } from "@tabler/icons-react";
import { useState } from "react";
import { OverlayIcon } from "./corner-overlay";
import { SheetCellButton } from "./overlay-sheet";

type Props = {
  isSelected: boolean;
  onClick: () => void;
};

/**
 * Batch-select toggle that leads an overlay sheet's header.
 * Selection state and payload are the caller's concern — this only renders the toggle affordance.
 * It carries `data-sheet-lead`, so a press on it doesn't pin a hover-opened sheet open.
 */
export default function SelectToggleButton({ isSelected, onClick }: Props) {
  // the tick lands with a pop only when pressed here, not when a selected card scrolls into view
  const [pressed, setPressed] = useState(false);

  return (
    <SheetCellButton
      data-sheet-lead
      onClick={() => {
        setPressed(true);
        onClick();
      }}
      aria-label={
        isSelected ? m.objekt_overlay_deselect() : m.objekt_overlay_select()
      }
    >
      <OverlayIcon
        icon={isSelected ? IconSquareCheckFilled : IconSquare}
        className={cn(
          pressed &&
            isSelected &&
            "animate-overlay-pop motion-reduce:animate-none",
        )}
      />
    </SheetCellButton>
  );
}
