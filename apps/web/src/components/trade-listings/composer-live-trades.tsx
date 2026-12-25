import { m } from "@/i18n/messages";
import { leavesTradeOut, type ListingFormValues } from "@/lib/universal/trade-listing-form";
import type { ListingTrade } from "@/lib/universal/trade-listings";
import { useWatch } from "react-hook-form";
import type { ComposerForm } from "./composer-split";

/**
 * Tells a poster editing a listing with trades under way that one of them won't count toward the
 * new terms (leavesTradeOut()), so they may end up with more than they need.
 */
export default function ComposerLiveTrades({
  form,
  trades,
}: {
  form: ComposerForm;
  trades: readonly ListingTrade[];
}) {
  const left = useWatch({
    control: form.control,
    compute: (values: ListingFormValues) => leavesTradeOut(values, trades),
  });

  return (
    left && (
      <p className="border-t border-border px-4 py-3 text-sm text-amber-700 md:px-5 dark:text-amber-500">
        {m.listing_composer_live_trade_left_out()}
      </p>
    )
  );
}
