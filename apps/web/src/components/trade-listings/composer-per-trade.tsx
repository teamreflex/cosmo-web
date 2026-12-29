import type { ComposerForm } from "@/hooks/use-offered-refusals";
import { m } from "@/i18n/messages";
import type { ListingFormWant } from "@/lib/universal/trade-listing-form";
import { type SplitOption, stepPerTrade, totalWanted } from "@apollo/trades/composer";
import type { ComponentProps } from "react";
import { writeSplit } from "./composer-split";
import ComposerStepper from "./composer-stepper";

type Props = {
  form: ComposerForm;
  /** the option's index in the form, and how it splits into trades */
  option: number;
  split: SplitOption<ListingFormWant>;
  size?: ComponentProps<typeof ComposerStepper>["size"];
};

/**
 * The want side of a ratio: how many of an option's objekts each trade
 * brings, stepped through the amounts that split what the poster needs
 * evenly.
 */
export default function PerTradeStepper({ form, option, split, size }: Props) {
  const fewer = stepPerTrade(split, -1);
  const more = stepPerTrade(split, 1);

  return (
    <ComposerStepper
      size={size}
      value={totalWanted(split.wants)}
      canDecrement={fewer !== null}
      canIncrement={more !== null}
      labels={{
        group: m.listing_composer_ratio_get_label(),
        fewer: m.listing_composer_ratio_get_fewer(),
        more: m.listing_composer_ratio_get_more(),
      }}
      valueClassName="text-amber-700 dark:text-amber-500"
      onStep={(delta) => {
        const next = delta === 1 ? more : fewer;
        if (next !== null) writeSplit(form, option, next);
      }}
    />
  );
}
