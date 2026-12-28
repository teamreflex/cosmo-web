import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { ReactNode } from "react";

type Props = {
  label: string;
  /** shown in place of the label, for a bar with little room */
  icon?: ReactNode;
  children: ReactNode;
};

/**
 * A button in a `SelectionBar` that opens a scrolling list.
 */
export default function SelectionBarPopover({ label, icon, children }: Props) {
  return (
    <Popover>
      <PopoverTrigger
        render={<Button type="button" variant="outline" size={icon ? "icon-sm" : "sm"} />}
        aria-label={icon ? label : undefined}
        title={icon ? label : undefined}
      >
        {icon ?? label}
      </PopoverTrigger>
      <PopoverContent className="p-0">
        <ScrollArea className="h-56">{children}</ScrollArea>
      </PopoverContent>
    </Popover>
  );
}
