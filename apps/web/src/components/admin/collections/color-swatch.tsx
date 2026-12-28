import { cn } from "@/lib/utils";
import type { ComponentProps } from "react";

type Props = Omit<ComponentProps<"input">, "type" | "value"> & { value: string };

/**
 * A native color picker that sits beside a text input for the same value.
 * It can only hold a full hex color, so it shows black for anything else, such as rgb().
 */
export default function ColorSwatch({ value, className, ...props }: Props) {
  return (
    <input
      type="color"
      value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : "#000000"}
      className={cn("h-9 w-10 shrink-0 rounded-sm border border-border bg-background", className)}
      {...props}
    />
  );
}
