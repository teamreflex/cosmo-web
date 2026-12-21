import { m } from "@/i18n/messages";
import { cn } from "@/lib/utils";
import {
  type Icon as TablerIcon,
  IconArrowUpRight,
  IconCheck,
  IconChevronRight,
  IconDots,
  IconLoader2,
  IconPlus,
  IconX,
} from "@tabler/icons-react";
import type { ComponentProps, PropsWithChildren, ReactNode } from "react";
import { OverlayIcon } from "./corner-overlay";

/** How the sheet's parts travel: the length and curve the picker's filter panel slides with. */
const GLIDE =
  "duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none";

/** A swap between two small glyphs in one spot. */
const MORPH =
  "transition-[rotate,opacity,scale] duration-200 ease-out motion-reduce:transition-none";

/** A row's entrance, which each kind of row staggers by its place among its siblings. */
const ENTER =
  "duration-200 ease-out fill-mode-backwards fade-in-0 motion-reduce:animate-none";

/** A row's tint under the pointer or the keyboard's focus, in the objekt's text colour. */
const WASH =
  "outline-hidden transition-colors hover:bg-(--objekt-text-color)/12 focus-visible:bg-(--objekt-text-color)/20";

/**
 * A first-pane row's box on a wide card.
 * A caption takes the same one, so its icon and words line up under the rows'.
 */
const ROW_WIDE =
  "@card-wide:h-overlay-row @card-wide:justify-start @card-wide:gap-1.5 @card-wide:py-0 @card-wide:pr-overlay-pad @card-wide:pl-[calc(var(--spacing-overlay-pad)-0.1875rem)]";

type OverlaySheetProps = Omit<ComponentProps<"div">, "className" | "style"> & {
  /**
   * `closed` is the chip, `bar` unfolds the header as far as a `SheetStatus` needs, and `pane`
   * unfolds to the band with the rows under it
   */
  state: "closed" | "bar" | "pane";
  /** whether a pane is pushed over the first one */
  pushed?: boolean;
  /** icon cells in the closed chip, which with its state glyphs set its width */
  cells: number;
  facts?: number;
};

/**
 * The top-left corner chip of an objekt card, which unfolds across the card into a header and a
 * stack of panes. It stops at the card's band and never grows past the card, whose rows scroll
 * instead. Its sizes scale with the card, so it sits inside an `@container` the card's width.
 */
export function OverlaySheet({
  state,
  pushed = false,
  cells,
  facts = 0,
  ...props
}: OverlaySheetProps) {
  return (
    <div
      {...props}
      data-sheet
      data-state={state}
      data-pushed={pushed}
      style={{ "--cells": cells, "--facts": facts }}
      className={cn(
        "group/sheet absolute top-0 left-0 flex h-overlay-bar max-h-full w-[calc(var(--cells)*var(--spacing-overlay-cell)+var(--facts)*(var(--spacing-overlay-icon)+0.3125rem)+2*var(--sheet-edge))] flex-col overflow-hidden rounded-br-photocard bg-(--objekt-background-color) text-xxs font-semibold text-(--objekt-text-color) transition-[width,height] @card-wide:text-xs",
        GLIDE,
        /**
         * What the header adds outside its cells, so its first and last icons sit as far from
         * the sheet's edges as from its top.
         */
        "[--sheet-edge:calc(var(--spacing-overlay-pad)-(var(--spacing-overlay-cell)-var(--spacing-overlay-icon))/2)]",
        // the cell a bar keeps for its tick, which the narrowest cards give to its words
        "[--bar-lead:var(--spacing-overlay-cell)] @max-card-mid:[--bar-lead:0px]",
        // a bar is as wide as that cell and its words, with a little air after them
        "data-[state=bar]:w-[min(var(--spacing-overlay-reach),calc(2*var(--sheet-edge)+var(--bar-lead)+var(--status-width,var(--spacing-overlay-reach))+0.25rem))]",
        "data-[state=pane]:h-[calc(var(--spacing-overlay-bar)+var(--pane-height,0px))] data-[state=pane]:w-overlay-reach",
      )}
    />
  );
}

type SheetHeaderProps = Pick<
  ComponentProps<"div">,
  "onPointerDown" | "children"
>;

/** The sheet's top row, which is all of it while closed. */
export function SheetHeader(props: SheetHeaderProps) {
  return (
    <div
      {...props}
      className="flex h-overlay-bar shrink-0 items-center px-(--sheet-edge)"
    />
  );
}

type SheetCellButtonProps = Omit<ComponentProps<"button">, "className"> & {
  /** folded out of the header, which gives its width to whatever shows instead */
  folded?: boolean;
};

/** An icon button filling one header cell, so the whole cell is its target. */
export function SheetCellButton({
  folded = false,
  ...props
}: SheetCellButtonProps) {
  return (
    <button
      type="button"
      {...props}
      inert={folded}
      className={cn(
        "flex h-overlay-bar shrink-0 items-center justify-center overflow-hidden outline-hidden transition-[width,opacity] [&>svg]:transition-[scale] hover:[&>svg]:scale-110",
        GLIDE,
        folded ? "w-0 opacity-0" : "w-overlay-cell",
      )}
    />
  );
}

type SheetSwapProps = {
  swapped: boolean;
  first: ReactNode;
  second: ReactNode;
  className?: string;
};

/**
 * Two contents sharing one header slot. The second slides in from the trailing side as the first
 * slides out the leading one, the way the panes under them travel.
 */
export function SheetSwap({
  swapped,
  first,
  second,
  className,
}: SheetSwapProps) {
  return (
    <div className={cn("relative h-overlay-bar", className)}>
      <div
        inert={swapped}
        className={cn(
          "absolute inset-0 flex items-center transition-[translate,opacity]",
          GLIDE,
          swapped && "-translate-x-2 opacity-0",
        )}
      >
        {first}
      </div>
      <div
        inert={!swapped}
        className={cn(
          "absolute inset-0 flex items-center transition-[translate,opacity]",
          GLIDE,
          !swapped && "translate-x-2 opacity-0",
        )}
      >
        {second}
      </div>
    </div>
  );
}

type SheetTitleProps = {
  /** the text where the sheet has room for it */
  wide: string;
  /** a shorter text for a narrow card, where the wide one can't fit */
  narrow: string;
};

export function SheetTitle({ wide, narrow }: SheetTitleProps) {
  return (
    <span className="truncate px-0.5">
      <span className="@card-wide:hidden">{narrow}</span>
      <span className="hidden @card-wide:inline">{wide}</span>
    </span>
  );
}

/**
 * Ref for a status's words. It gives the sheet their width as `--status-width`, which is how
 * far a bar unfolds.
 */
function reportStatusWidth(words: HTMLSpanElement | null) {
  if (words === null) return;

  words.closest<HTMLElement>("[data-sheet]")?.style.setProperty(
    "--status-width",
    // the words, and the status's padding either side of them
    `${Math.ceil(words.getBoundingClientRect().width) + 4}px`,
  );
}

type SheetStatusProps = {
  /** what the sheet is saying, or nothing while it isn't */
  text: string | undefined;
  className?: string;
};

/**
 * What a sheet says in its header while it is a bar, beside a `SheetStatusTick`.
 * It is announced as it appears.
 */
export function SheetStatus({ text, className }: SheetStatusProps) {
  return (
    <span
      role="status"
      className={cn(
        "min-w-0 truncate",
        text !== undefined && "px-0.5",
        className,
      )}
    >
      {text !== undefined && <span ref={reportStatusWidth}>{text}</span>}
    </span>
  );
}

type SheetStatusTickProps = {
  /** whether the sheet is saying something, which puts the tick in the cell */
  shown: boolean;
  /** what the cell holds the rest of the time; without it the cell is only there for the tick */
  children?: ReactNode;
};

/**
 * The header's first cell, which holds a tick beside a `SheetStatus` while the sheet is a bar.
 * The narrowest cards give the cell to the status's words.
 */
export function SheetStatusTick({ shown, children }: SheetStatusTickProps) {
  return (
    <SheetSwap
      className={cn(
        "shrink-0 overflow-hidden",
        shown
          ? "w-(--bar-lead)"
          : children === undefined
            ? "w-0"
            : "w-overlay-cell",
      )}
      swapped={shown}
      first={children}
      second={shown && <SheetTick className="mx-auto size-overlay-icon" />}
    />
  );
}

export type SheetFact = {
  key: string;
  icon: TablerIcon;
  /** read out in place of the glyph */
  label: string;
};

type SheetHandleProps = Omit<
  ComponentProps<"button">,
  "children" | "className"
> & {
  /** what pressing it does, read out after the facts */
  label: string;
  open: boolean;
  /** what is true of the objekt, shown in the chip without opening it */
  facts: SheetFact[];
};

/**
 * The button that opens and closes a sheet. Closed, it leads with the objekt's state glyphs;
 * open, they fold away and its dots turn into a cross.
 */
export function SheetHandle({
  label,
  open,
  facts,
  ...props
}: SheetHandleProps) {
  return (
    <button
      type="button"
      {...props}
      aria-expanded={open}
      className="flex h-overlay-bar shrink-0 items-center outline-hidden"
    >
      {facts.map((fact) => (
        <span
          key={fact.key}
          className={cn(
            "mr-px flex h-[calc(var(--spacing-overlay-icon)+0.25rem)] w-[calc(var(--spacing-overlay-icon)+0.25rem)] shrink-0 items-center justify-center overflow-hidden rounded-sm bg-(--objekt-text-color)/20 transition-[width,margin,opacity]",
            GLIDE,
            open && "mr-0 w-0 opacity-0",
          )}
        >
          <OverlayIcon icon={fact.icon} />
          <span className="sr-only">{fact.label}</span>
        </span>
      ))}
      <span className="sr-only">{label}</span>
      <span className="relative flex h-full w-overlay-cell items-center justify-center">
        <OverlayIcon
          icon={IconDots}
          className={cn(MORPH, open && "scale-50 rotate-90 opacity-0")}
        />
        <OverlayIcon
          icon={IconX}
          className={cn(
            "absolute",
            MORPH,
            !open && "scale-50 -rotate-90 opacity-0",
          )}
        />
      </span>
    </button>
  );
}

/** The area under the header, which the panes share. */
export function SheetTrack({ children }: PropsWithChildren) {
  return <div className="relative min-h-0 flex-1">{children}</div>;
}

/**
 * Ref for a pane's content. It keeps the sheet's `--pane-height` at the content's height, which
 * is the height the sheet unfolds to.
 */
function reportPaneHeight(content: HTMLDivElement | null) {
  if (content === null) return undefined;

  const observer = new ResizeObserver(() => {
    content
      .closest<HTMLElement>("[data-sheet]")
      ?.style.setProperty("--pane-height", `${content.offsetHeight}px`);
  });
  observer.observe(content);
  return () => observer.disconnect();
}

type SheetPaneProps = {
  /** `root` is the first pane, `pushed` the one that slides in over it */
  side: "root" | "pushed";
  /** the pane showing in an open sheet, which sets the sheet's height */
  active: boolean;
  className?: string;
  children: ReactNode;
};

export function SheetPane({
  side,
  active,
  className,
  children,
}: SheetPaneProps) {
  return (
    <div
      inert={!active}
      className={cn(
        "absolute inset-0 no-scrollbar overflow-y-auto overscroll-contain transition-[translate,opacity]",
        GLIDE,
        side === "root"
          ? "group-data-[pushed=true]/sheet:-translate-x-1/4 group-data-[pushed=true]/sheet:opacity-0"
          : "translate-x-full group-data-[pushed=true]/sheet:translate-x-0",
      )}
    >
      <div ref={active ? reportPaneHeight : undefined} className={className}>
        {children}
      </div>
    </div>
  );
}

type SheetRowProps = Omit<ComponentProps<"button">, "children" | "style"> & {
  icon: TablerIcon;
  label: string;
  /**
   * one word for a narrow card, where the row is a cell with its label under the icon, when the
   * label isn't one already
   */
  short?: string;
  /** a toggle that is on */
  pressed?: boolean;
  /** busy: it ignores presses, and keeps the focus that a `disabled` button would drop */
  pending?: boolean;
  /** opens a pane instead of acting */
  pushes?: boolean;
};

/**
 * An action in a sheet's first pane: a labelled row on a wide card, and a cell of a two-column
 * grid on a narrow one. The narrowest cards drop the label and keep the icon.
 */
export function SheetRow({
  icon,
  label,
  short = label,
  pressed,
  pending = false,
  pushes = false,
  className,
  onClick,
  ...props
}: SheetRowProps) {
  return (
    <button
      type="button"
      {...props}
      aria-label={label}
      aria-pressed={pressed}
      aria-disabled={pending}
      onClick={pending ? undefined : onClick}
      className={cn(
        "flex min-w-0 flex-col items-center justify-center gap-0.5 py-1 slide-in-from-top-1 group-data-[state=pane]/sheet:animate-in group-data-[state=pane]/sheet:[animation-delay:calc((sibling-index()-1)*25ms)] @card-wide:flex-row",
        ROW_WIDE,
        WASH,
        ENTER,
        className,
      )}
    >
      <span
        data-pressed={pressed}
        className="flex size-[calc(var(--spacing-overlay-icon)+0.375rem)] shrink-0 items-center justify-center rounded-md transition-colors data-[pressed=true]:animate-overlay-pop data-[pressed=true]:bg-(--objekt-text-color)/20 motion-reduce:animate-none"
      >
        {pending ? (
          <OverlayIcon
            icon={IconLoader2}
            className="motion-safe:animate-spin"
          />
        ) : (
          <OverlayIcon icon={icon} />
        )}
      </span>
      <span className="max-w-full truncate px-0.5 @max-card-mid:hidden @card-wide:hidden">
        {short}
      </span>
      <span className="hidden min-w-0 flex-1 truncate text-left @card-wide:block">
        {label}
      </span>
      {pushes && (
        <IconChevronRight className="hidden size-3.5 shrink-0 opacity-70 @card-wide:block" />
      )}
    </button>
  );
}

type SheetCaptionProps = {
  icon: TablerIcon;
  children: ReactNode;
};

/**
 * A line that closes a first pane under its rows, stating something about the objekt. It is a row
 * of its own on a wide card; on a narrow one it runs under the grid's cells, the width of both and
 * without its icon, so its words fit.
 */
export function SheetCaption({ icon, children }: SheetCaptionProps) {
  return (
    <div
      className={cn(
        "col-span-2 flex min-w-0 items-center justify-center px-1 py-1 text-center font-medium opacity-80 @card-wide:col-span-1 @card-wide:text-left",
        ROW_WIDE,
      )}
    >
      <span className="hidden size-[calc(var(--spacing-overlay-icon)+0.375rem)] shrink-0 items-center justify-center @card-wide:flex">
        <OverlayIcon icon={icon} />
      </span>
      <span className="line-clamp-2 min-w-0">{children}</span>
    </div>
  );
}

type SheetNoteProps = {
  loading?: boolean;
  children: ReactNode;
};

/** A line where a pane's items would be, such as why there are none. */
export function SheetNote({ loading = false, children }: SheetNoteProps) {
  return (
    <div className="flex h-overlay-row min-w-0 items-center gap-1.5 px-1.5 font-medium opacity-80 @card-wide:px-2.5">
      {loading && (
        <OverlayIcon icon={IconLoader2} className="motion-safe:animate-spin" />
      )}
      <span className="min-w-0 truncate">{children}</span>
    </div>
  );
}

/**
 * Where an item stands: `leaves` hands off to a dialog and closes the sheet, `held` already has
 * the objekt.
 */
type SheetItemStatus = "idle" | "pending" | "done" | "leaves" | "held";

type SheetItemProps = Pick<
  ComponentProps<"button">,
  "aria-label" | "onClick"
> & {
  label: string;
  /** what leads the row, such as a binder's spine colour */
  lead?: ReactNode;
  badge?: string;
  status: SheetItemStatus;
};

/** A destination in a pushed pane, such as one list or one binder. */
export function SheetItem({
  label,
  lead,
  badge,
  status,
  ...props
}: SheetItemProps) {
  const busy = status === "pending" || status === "done";

  return (
    <button
      type="button"
      {...props}
      disabled={status === "held"}
      className={cn(
        "flex h-overlay-row w-full min-w-0 items-center gap-1 px-1.5 text-left slide-in-from-right-2 group-data-[pushed=true]/sheet:animate-in group-data-[pushed=true]/sheet:[animation-delay:calc((sibling-index()+1)*25ms)] disabled:opacity-70 disabled:hover:bg-transparent @card-wide:gap-1.5 @card-wide:px-2.5",
        WASH,
        ENTER,
      )}
    >
      {lead}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {badge !== undefined && (
        <span
          className={cn(
            // on a narrow card the badge is bare text, and on the narrowest it is gone
            "shrink-0 text-xxs font-medium opacity-80 @max-card-mid:hidden @card-wide:rounded-full @card-wide:bg-(--objekt-text-color)/15 @card-wide:px-1.5 @card-wide:py-px @card-wide:opacity-100",
            busy && "@max-card-wide:hidden",
          )}
        >
          {badge}
        </span>
      )}
      {status === "held" && (
        <span className="hidden shrink-0 font-medium @card-wide:inline">
          {m.binder_add_already_in()}
        </span>
      )}
      <SheetItemGlyph status={status} />
    </button>
  );
}

const GLYPH = "size-3 shrink-0 @card-wide:size-3.5";

function SheetItemGlyph({ status }: { status: SheetItemStatus }) {
  switch (status) {
    case "idle":
      return (
        <IconPlus className={cn(GLYPH, "hidden opacity-70 @card-wide:block")} />
      );
    case "pending":
      return <IconLoader2 className={cn(GLYPH, "motion-safe:animate-spin")} />;
    case "done":
      return <SheetTick className={GLYPH} />;
    case "leaves":
      return (
        <IconArrowUpRight
          className={cn(GLYPH, "hidden opacity-70 @card-wide:block")}
        />
      );
    case "held":
      // a wide card says so in words instead
      return <IconCheck className="size-3 shrink-0 @card-wide:hidden" />;
  }
}

/** A tick that draws itself, which is how a sheet shows that something landed. */
function SheetTick({ className }: { className?: string }) {
  return (
    <IconCheck
      className={cn(
        "[&_path]:animate-overlay-draw [&_path]:[stroke-dasharray:24] motion-reduce:[&_path]:animate-none",
        className,
      )}
    />
  );
}
