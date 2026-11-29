import { cn } from "@/lib/utils";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import type { ReactNode } from "react";

/**
 * Where each card of a fan sits, front first: the front card upright, the
 * ones behind it turned further out.
 */
const fanPlacements = [
  "z-3 top-1.5 left-0",
  "z-2 top-1 left-1.25 rotate-3",
  "z-1 top-0.5 left-2.5 rotate-8",
];

/**
 * Below md a fan is only as wide as its cards, so a lone card sits by the
 * text beside it; from md every fan is as wide as three, so that text lines
 * up down a list.
 */
const fanWidths = ["max-md:w-8", "max-md:w-9.25", "max-md:w-10.5"];

/**
 * A fan of up to three photocard-sized cards, `count` of them. It's
 * decorative, so the text beside it names what it shows.
 */
export function CardFan({
  count,
  children,
}: {
  count: number;
  children: ReactNode;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative isolate h-15 shrink-0 md:w-12",
        fanWidths[Math.min(Math.max(count, 1), fanWidths.length) - 1],
      )}
    >
      {children}
    </span>
  );
}

/**
 * One card of a CardFan, `index` from the front.
 */
export function FanCard({
  index,
  render,
  ...props
}: useRender.ComponentProps<"span"> & { index: number }) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(
          "absolute flex h-12.5 w-8 overflow-hidden rounded-[3px] ring-1 ring-card",
          fanPlacements[index],
        ),
      },
      props,
    ),
    render,
  });
}
