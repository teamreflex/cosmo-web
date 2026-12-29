import { m } from "@/i18n/messages";
import type { RatioNote, RatioWant } from "@/lib/client/listing-composer";
import { cn } from "@/lib/utils";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { type ReactNode, useId } from "react";
import { Toggle } from "../ui/toggle";
import ComposerStepper from "./composer-stepper";

type Props = {
  /** how many of the offered objekts one trade takes */
  unitSize: number;
  /** whether it takes the whole pool however the pool changes */
  bundle: boolean;
  offered: number;
  want: RatioWant;
  /**
   * steps how many of the wanted objekts one trade brings, when the poster can choose, with the
   * price beside them
   */
  get: { stepper: ReactNode; price: string | null } | null;
  /** what the ratio lets people do */
  note: RatioNote;
  /** the listing's own way to close, under the note */
  children?: ReactNode;
  /** a number of objekts, or undefined for the whole pool however it changes */
  onChange: (unitSize: number | undefined) => void;
};

/**
 * How many of the poster's objekts one trade takes against what it brings them, "1 : 2". The poster
 * steps or types their side, between one and every objekt offered. "All" makes it a bundle, which
 * takes the whole pool as the pool changes, where a number stays as it was set. They step the other
 * side too while the want rows say what they need in all (`get`); otherwise it follows the rows. An
 * edit whose ratio takes more than the pool now holds only steps down. A listing with no asking
 * price, or with several options, whose boxes each hold their own side, shows only the poster's.
 */
export default function ComposerRatio({
  unitSize,
  bundle,
  offered,
  want,
  get,
  note,
  children,
  onChange,
}: Props) {
  const titleId = useId();
  const all = (className: string) => (
    <Toggle
      pressed={bundle}
      onPressedChange={(pressed) => onChange(pressed ? undefined : 1)}
      className={cn(
        "border border-transparent aria-pressed:border-cosmo/60 aria-pressed:bg-cosmo/10",
        className,
      )}
    >
      {m.listing_composer_ratio_all({ offered })}
    </Toggle>
  );

  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-cosmo/30 bg-cosmo/5 px-4 py-4"
    >
      <div className="flex max-w-full shrink-0 flex-col gap-1 max-md:w-full">
        <div className="flex items-center justify-between gap-3">
          <span
            id={titleId}
            className="text-xxs font-medium tracking-widest text-cosmo uppercase dark:text-cosmo-text"
          >
            {m.listing_composer_ratio()}
          </span>
          {/* phones keep "All" on the heading's line, so both sides of the ratio fit on one */}
          {all("-mt-3.5 -mb-0.5 h-8 border-border md:hidden")}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <ComposerStepper
            size="lg"
            value={unitSize}
            canDecrement={unitSize > 1}
            canIncrement={unitSize < offered}
            labels={{
              group: m.listing_composer_ratio_label(),
              fewer: m.listing_composer_ratio_fewer(),
              more: m.listing_composer_ratio_more(),
            }}
            valueClassName="text-teal-700 dark:text-teal-500"
            onStep={(delta) => onChange(unitSize + delta)}
            onType={(typed) => onChange(Math.min(typed, offered))}
          >
            {all("max-md:hidden")}
          </ComposerStepper>
          {want.kind !== "offers" && (
            <span className="flex items-center gap-2.5">
              <span aria-hidden className="text-2xl text-muted-foreground">
                :
              </span>
              {get?.stepper}
              {(get === null || get.price !== null) && (
                <span className="min-w-9 text-center text-2xl font-bold text-amber-700 tabular-nums dark:text-amber-500">
                  {get === null ? want.text : `+ ${get.price}`}
                </span>
              )}
            </span>
          )}
        </div>
      </div>
      <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-1 text-sm leading-relaxed">
        <p>
          {want.kind === "offers" ? (
            <ParaglideMessage
              message={m.listing_composer_ratio_each_offer}
              inputs={{ give: unitSize }}
              markup={{ b: Bold }}
            />
          ) : (
            <ParaglideMessage
              message={
                want.kind === "price"
                  ? m.listing_composer_ratio_each_price
                  : m.listing_composer_ratio_each
              }
              inputs={{ give: unitSize, get: want.text }}
              markup={{ b: Bold }}
            />
          )}
        </p>
        <p className={note.short ? "text-amber-700 dark:text-amber-500" : "text-muted-foreground"}>
          {note.text}
        </p>
        {children}
      </div>
    </section>
  );
}

function Bold({ children }: { children?: ReactNode }) {
  return <strong className="font-mono font-bold tabular-nums">{children}</strong>;
}
