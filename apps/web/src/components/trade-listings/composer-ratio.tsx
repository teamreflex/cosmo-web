import { m } from "@/i18n/messages";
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
  /**
   * the want side: objekts or a price beside them, or a price alone (a sale), with what the want rows and the claimer's payment ask for in total, "2 + $3.00"; or `offers`: no asking price, or several options, which shows no want side
   */
  want: { kind: "offers" } | { kind: "objekts" | "price"; text: string };
  /** a number of objekts, or undefined for the whole pool however it changes */
  onChange: (unitSize: number | undefined) => void;
};

/**
 * How many of the poster's objekts one trade takes against what the want rows ask for, "1 : 2". The
 * poster steps or types their side, between one and every objekt offered, and the other side follows
 * the rows. "All" makes it a bundle, which takes the whole pool as the pool changes, where a number
 * stays as it was set. Beside it, what that lets people do: trade a few at a time, choosing which, or
 * everything in one go. An edit whose ratio takes more than the pool now holds says so instead, and
 * only steps down. With several options, the want side reads them joined by "or". A listing with no
 * asking price shows only the poster's side.
 */
export default function ComposerRatio({ unitSize, bundle, offered, want, onChange }: Props) {
  const titleId = useId();

  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-cosmo/30 bg-cosmo/5 px-4 py-4"
    >
      <div className="flex max-w-full shrink-0 flex-col gap-1">
        <span
          id={titleId}
          className="text-xxs font-medium tracking-widest text-cosmo uppercase dark:text-cosmo-text"
        >
          {m.listing_composer_ratio()}
        </span>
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
            <Toggle
              pressed={bundle}
              onPressedChange={(pressed) => onChange(pressed ? undefined : 1)}
              className="border border-transparent aria-pressed:border-cosmo/60 aria-pressed:bg-cosmo/10 max-md:h-11"
            >
              {m.listing_composer_ratio_all({ offered })}
            </Toggle>
          </ComposerStepper>
          {want.kind !== "offers" && (
            <span className="flex items-center gap-2.5">
              <span aria-hidden className="text-2xl text-muted-foreground">
                :
              </span>
              <span className="min-w-9 text-center text-2xl font-bold text-amber-700 tabular-nums dark:text-amber-500">
                {want.text}
              </span>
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
        {unitSize > offered ? (
          <p className="text-amber-700 dark:text-amber-500">
            {m.listing_composer_reason_ratio({ unitSize, offered })}
          </p>
        ) : (
          <p className="text-muted-foreground">
            {bundle
              ? m.listing_composer_ratio_bundle({ offered })
              : unitSize === offered
                ? m.listing_composer_ratio_held({ offered })
                : m.listing_composer_ratio_times({
                    count: Math.floor(offered / unitSize),
                    offered,
                  })}
          </p>
        )}
      </div>
    </section>
  );
}

function Bold({ children }: { children?: ReactNode }) {
  return <strong className="font-mono font-bold tabular-nums">{children}</strong>;
}
