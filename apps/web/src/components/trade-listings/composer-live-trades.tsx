import type { ComposerForm } from "@/hooks/use-offered-refusals";
import { m } from "@/i18n/messages";
import {
  type ComposerMode,
  leavesTradeOut,
  type ListingFormValues,
} from "@/lib/universal/trade-listing-form";
import { useWatch } from "react-hook-form";

/**
 * Tells a poster editing a listing with trades under way that one of them won't count toward the
 * new terms (leavesTradeOut()), so they may end up with more than they need.
 */
export default function ComposerLiveTrades({
  form,
  mode,
}: {
  form: ComposerForm;
  mode: Extract<ComposerMode, { kind: "edit" }>;
}) {
  const left = useWatch({
    control: form.control,
    compute: (values: ListingFormValues) => leavesTradeOut(values, mode),
  });

  return (
    left && (
      <p className="border-t border-border px-4 py-3 text-sm text-amber-700 dark:text-amber-500">
        {m.listing_composer_live_trade_left_out()}
      </p>
    )
  );
}
