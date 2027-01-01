import { cn } from "@/lib/utils";
import { IconMinus, IconPlus } from "@tabler/icons-react";
import { type ReactNode, useId, useState } from "react";
import { Button } from "../ui/button";

type Props = {
  value: number;
  canDecrement: boolean;
  canIncrement: boolean;
  onStep: (delta: 1 | -1) => void;
  /** lets the number be typed too, one or more, which the caller holds to its cap */
  onType?: (value: number) => void;
  /** "lg" is the Ratio control's, whose numbers are the strip's headline */
  size?: keyof typeof sizes;
  /** what the group and its buttons are called */
  labels: { group: string; fewer: string; more: string };
  className?: string;
  valueClassName?: string;
  /** another control for the same number, after the buttons */
  children?: ReactNode;
};

const sizes = {
  sm: {
    group: "h-9 rounded-sm px-1 max-md:h-10",
    button: "icon-xs",
    buttonClassName: "text-muted-foreground max-md:size-8",
    value: "min-w-4 font-mono text-sm",
  },
  lg: {
    group: "rounded-md bg-background p-0.5",
    button: "icon",
    buttonClassName: "touch-manipulation max-md:size-11",
    value: "min-w-9 text-2xl",
  },
} as const;

/**
 * A number between two buttons: how many objekts a want row asks for, or a side of the ratio, of
 * which the poster's can be typed as well. The caps disable the buttons rather than the number moving
 * past them.
 */
export default function ComposerStepper({
  value,
  canDecrement,
  canIncrement,
  onStep,
  onType,
  size = "sm",
  labels,
  className,
  valueClassName,
  children,
}: Props) {
  const labelId = useId();
  const variant = sizes[size];
  const numberClassName = cn("text-center font-bold tabular-nums", variant.value, valueClassName);

  return (
    <span
      role="group"
      aria-labelledby={labelId}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 border border-border has-[input:focus-visible]:border-cosmo/60",
        variant.group,
        className,
      )}
    >
      <span id={labelId} className="sr-only">
        {labels.group}
      </span>
      <Button
        type="button"
        variant="ghost"
        size={variant.button}
        aria-label={labels.fewer}
        disabled={!canDecrement}
        onClick={() => onStep(-1)}
        className={variant.buttonClassName}
      >
        <IconMinus />
      </Button>
      {onType !== undefined && (
        <TypedValue
          value={value}
          labelId={labelId}
          onStep={(delta) => {
            if (delta > 0 ? canIncrement : canDecrement) onStep(delta);
          }}
          onType={onType}
          className={numberClassName}
        />
      )}
      <output aria-live="polite" className={onType === undefined ? numberClassName : "sr-only"}>
        {value}
      </output>
      <Button
        type="button"
        variant="ghost"
        size={variant.button}
        aria-label={labels.more}
        disabled={!canIncrement}
        onClick={() => onStep(1)}
        className={variant.buttonClassName}
      >
        <IconPlus />
      </Button>
      {children}
    </span>
  );
}

/**
 * The number as a field, which applies each number as it is typed. What was typed stays on screen
 * until the field is left, so it can be emptied on the way to another number, and then reads the
 * number that applies. Enter leaves the field instead of posting the form around it.
 */
function TypedValue({
  value,
  labelId,
  onStep,
  onType,
  className,
}: {
  value: number;
  labelId: string;
  onStep: (delta: 1 | -1) => void;
  onType: (value: number) => void;
  className: string;
}) {
  const [typed, setTyped] = useState<string | null>(null);

  function step(delta: 1 | -1) {
    setTyped(null);
    onStep(delta);
  }

  return (
    <input
      type="text"
      inputMode="numeric"
      enterKeyHint="done"
      autoComplete="off"
      aria-labelledby={labelId}
      value={typed ?? value}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => {
        // Japanese and Chinese keyboards can type full-width digits, which NFKC turns into plain ones
        const digits = event.target.value.normalize("NFKC");
        if (!/^\d*$/.test(digits)) return;
        // kept as typed, because rewriting the field would break off the keyboard's composition
        setTyped(event.target.value);
        if (Number(digits) > 0) onType(Number(digits));
      }}
      onBlur={() => setTyped(null)}
      onKeyDown={(event) => {
        switch (event.key) {
          case "Enter":
            event.preventDefault();
            event.currentTarget.blur();
            break;
          case "ArrowUp":
            event.preventDefault();
            step(1);
            break;
          case "ArrowDown":
            event.preventDefault();
            step(-1);
            break;
        }
      }}
      className={cn("w-12 rounded-sm bg-muted/60 outline-none hover:bg-muted", className)}
    />
  );
}
