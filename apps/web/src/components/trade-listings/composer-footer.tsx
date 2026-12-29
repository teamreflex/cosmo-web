import type { ComposerForm, OfferedRefusals } from "@/hooks/use-offered-refusals";
import { m } from "@/i18n/messages";
import { blockedReason, footerSummary, priceText, withPrice } from "@/lib/client/listing-composer";
import { rangeMatchCountQuery } from "@/lib/queries/trade-listings";
import {
  composerBlock,
  type ComposerMode,
  formUnitSize,
  mostTrades,
  parsedRanges,
} from "@/lib/universal/trade-listing-form";
import { rangeCounts } from "@/lib/universal/trade-listings";
import { totalWanted } from "@apollo/trades/composer";
import { useQueries } from "@tanstack/react-query";
import { type ReactNode, useId } from "react";
import { useWatch } from "react-hook-form";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";

/**
 * One trade at a glance, the ratio's two sides, why posting is held back
 * when it is, and the buttons. On phones the footer stays pinned under the
 * scrolling form.
 */
export default function ComposerFooter({
  form,
  mode,
  currency,
  rosters,
  offering: { offered, tokenIds, refusals },
  pending,
  cancel,
}: {
  form: ComposerForm;
  mode: ComposerMode;
  currency: string;
  rosters: ReadonlyMap<string, readonly string[]>;
  offering: OfferedRefusals;
  pending: boolean;
  cancel: ReactNode;
}) {
  const reasonId = useId();
  const [unitSize, maxUnits, trades, options, offeredPayment, payment, note] = useWatch({
    control: form.control,
    name: ["unitSize", "maxUnits", "trades", "options", "offeredPayment", "payment", "note"],
  });
  const most = mostTrades({ offered, unitSize, maxUnits, trades, options });
  const rangeRows = options.flat().flatMap((want) => {
    if (want.kind !== "range") return [];
    const ranges = parsedRanges(want.ranges);
    return ranges === null ? [] : [{ ranges, version: want.version }];
  });
  // the range rows count their own matches, keyed as the schema reads them; this reads the counts they cached
  const rangeMatches = useQueries({
    queries: rangeRows.map(({ ranges }) => ({ ...rangeMatchCountQuery(ranges), enabled: false })),
    combine: (results) =>
      results.map(({ data }, index) => data && rangeCounts(data, rangeRows[index]?.version)),
  });
  const reason = blockedReason(
    composerBlock({
      offered: offered.length,
      refused: tokenIds.filter((tokenId) => refusals.has(tokenId)).length,
      options,
      offeredPayment,
      payment,
      unitSize,
      maxUnits,
      trades,
      rangeMatches,
      rosters,
      note: note ?? "",
    }),
    {
      unitSize: formUnitSize({ offered, unitSize }),
      offered: offered.length,
      emptyOption: options.findIndex((wants) => wants.length === 0) + 1,
    },
  );

  return (
    <div className="flex shrink-0 flex-col gap-2 border-t border-border bg-background/95 px-4 pt-2.5 pb-[calc(1rem+env(safe-area-inset-bottom))] md:flex-row md:flex-wrap md:items-center md:gap-x-3">
      <span className="text-center text-xs text-muted-foreground tabular-nums md:text-left">
        {footerSummary(
          // a buy listing's side is its payment alone, or an offer with no asking price
          maxUnits !== undefined && offeredPayment !== undefined
            ? offeredPayment.amount === undefined
              ? m.listing_payment_offer()
              : priceText(offeredPayment.amount, currency)
            : withPrice(
                m.listing_composer_footer_offered({
                  count: formUnitSize({ offered, unitSize }),
                }),
                offeredPayment?.amount,
                currency,
              ),
          options,
          payment?.mode,
          currency,
        )}
        {most !== null &&
          most > 0 &&
          totalWanted(options.flat()) > 0 &&
          ` · ${m.listing_composer_up_to_trades({ count: most })}`}
      </span>
      {reason !== null && (
        <span
          id={reasonId}
          className="text-center text-xs text-amber-700 md:text-left dark:text-amber-500"
        >
          {reason}
        </span>
      )}
      <div className="flex gap-2 md:ml-auto">
        {cancel}
        <Button
          type="submit"
          disabled={reason !== null || pending}
          aria-describedby={reason === null ? undefined : reasonId}
          className="max-md:h-11 max-md:flex-1"
        >
          {mode.kind === "create" ? m.listing_composer_post() : m.listing_composer_save()}
          {pending && <Spinner />}
        </Button>
      </div>
    </div>
  );
}
