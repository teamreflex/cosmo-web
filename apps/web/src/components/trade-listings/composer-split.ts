import type { ComposerForm } from "@/hooks/use-offered-refusals";
import { dirtyOptions, type ListingFormWant } from "@/lib/universal/trade-listing-form";
import type { SplitOption } from "@apollo/trades/composer";

/**
 * Writes how an option's rows split into trades. Only the rows whose count moved are set, each on
 * its own, so the option's rows keep their fields and the stepper that was pressed keeps its focus.
 */
export function writeSplit(
  form: ComposerForm,
  option: number,
  { wants, trades }: SplitOption<ListingFormWant>,
) {
  const current = form.getValues(`options.${option}`);
  wants.forEach((want, index) => {
    const row = current[index];
    if (want.kind !== "payment" && (row?.kind === "payment" || row?.count !== want.count)) {
      form.setValue(`options.${option}.${index}`, want, dirtyOptions(form));
    }
  });
  if (form.getValues("trades") !== undefined) {
    form.setValue(`trades.${option}`, trades, dirtyOptions(form));
  }
}
