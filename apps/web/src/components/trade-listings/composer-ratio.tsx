import { m } from "@/i18n/messages";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { type ReactNode, useId } from "react";
import ComposerStepper from "./composer-stepper";

/**
 * The want side: objekts or a price beside them, or a price alone (a sale),
 * with what one trade asks for, "2 + $3.00"; or `offers`: no asking price,
 * or several options, which shows no want side.
 */
export type RatioWant =
  { kind: "offers" } | { kind: "objekts" | "price"; text: string };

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
  onChange: (unitSize: number) => void;
};

/**
 * What the ratio lets people do. `short` when the pool is too small for one
 * trade, or for all the poster needs, which shows it in amber.
 */
export type RatioNote = { text: string; short: boolean };

/**
 * How many of the poster's objekts one trade takes against what it brings
 * them, "1 : 2". The poster steps their side between one and every objekt
 * offered. Stepping up to the whole pool makes it a bundle, which takes all
 * of it as the pool changes; a ratio held at the pool's size by removed
 * objekts steps once more to become one. They step the other side too while
 * the want rows say what they need in all (`get`); otherwise it follows the
 * rows. A listing with no asking price, or with several options, whose
 * boxes each hold their own side, shows only the poster's.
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

  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-cosmo/30 bg-cosmo/5 px-4 py-4 md:px-5"
    >
      <div className="flex shrink-0 flex-col gap-1">
        <span
          id={titleId}
          className="text-xxs font-medium tracking-widest text-cosmo uppercase dark:text-cosmo-text"
        >
          {m.listing_composer_ratio()}
        </span>
        <div className="flex items-center gap-2.5">
          <ComposerStepper
            size="lg"
            value={unitSize}
            canDecrement={unitSize > 1}
            canIncrement={!bundle && unitSize <= offered}
            labels={{
              group: m.listing_composer_ratio_label(),
              fewer: m.listing_composer_ratio_fewer(),
              more: m.listing_composer_ratio_more(),
            }}
            valueClassName="text-teal-700 dark:text-teal-500"
            onStep={(delta) => onChange(unitSize + delta)}
          />
          {want.kind !== "offers" && (
            <>
              <span
                aria-hidden
                className="font-mono text-2xl text-muted-foreground"
              >
                :
              </span>
              {get?.stepper}
              {(get === null || get.price !== null) && (
                <span className="min-w-9 text-center font-mono text-2xl font-bold text-amber-700 tabular-nums dark:text-amber-500">
                  {get === null ? want.text : `+ ${get.price}`}
                </span>
              )}
            </>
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
        <p
          className={
            note.short
              ? "text-amber-700 dark:text-amber-500"
              : "text-muted-foreground"
          }
        >
          {note.text}
        </p>
        {children}
      </div>
    </section>
  );
}

function Bold({ children }: { children?: ReactNode }) {
  return (
    <strong className="font-mono font-bold tabular-nums">{children}</strong>
  );
}
