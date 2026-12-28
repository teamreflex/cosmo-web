import { m } from "@/i18n/messages";
import { formatAmount, joinOptions, withPayment } from "@/lib/client/trade-listings";
import type { composerBlock, ListingFormValues } from "@/lib/universal/trade-listing-form";
import type { ListingOfferMode } from "@apollo/database/web/types";
import { MAX_NOTE_LENGTH } from "@apollo/trades/caps";
import { totalWanted } from "@apollo/trades/composer";
import { amountSchema } from "@apollo/trades/payment";
import { MAX_RANGE_VALUES } from "@apollo/trades/range";

/**
 * What one trade asks for, as the ratio shows it: each option's phrase (optionPhrases()) with its objekts as a bare count, the options joined by "or". Null means every option asks for nothing but an offer.
 */
export function wantedText(options: ListingFormValues["options"], currency: string) {
  const phrases = optionPhrases(options, currency, (count) => String(count));
  return phrases.length === 0 ? null : joinOptions(phrases);
}

/**
 * Each option as a phrase: its objekts as countText words them, plus the claimer's payment in the listing's currency once its amount reads, "2 + $3.00", or the payment alone. An option asking for nothing but an offer has no phrase.
 */
function optionPhrases(
  options: ListingFormValues["options"],
  currency: string,
  countText: (count: number) => string,
) {
  return options.flatMap((wants) => {
    const wanted = totalWanted(wants);
    const row = wants.find((want) => want.kind === "payment");
    if (row === undefined) return [countText(wanted)];
    if (row.amount === undefined) return wanted === 0 ? [] : [countText(wanted)];
    const price = priceText(row.amount, currency);
    return [wanted === 0 ? price : withPayment(countText(wanted), price)];
  });
}

// an amount as typed, in the listing's currency once it reads, else "…"
export function priceText(amount: string, currency: string) {
  const parsed = amountSchema.safeParse(amount);
  return parsed.success ? formatAmount(parsed.data, currency) : "…";
}

// a side of the summary with its payment added, "1 objekt + $3.00"
export function withPrice(text: string, amount: string | undefined, currency: string) {
  return amount === undefined ? text : withPayment(text, priceText(amount, currency));
}

/**
 * One trade at a glance in the footer, "1 objekt ⇄ $3.00": each option's
 * objekts, payment or both, joined by "or", with "open to offers" when
 * the listing takes offers beside its prices. A listing with no asking
 * price reads as the poster's side taking offers.
 */
export function footerSummary(
  offered: string,
  options: ListingFormValues["options"],
  mode: ListingOfferMode | undefined,
  currency: string,
) {
  const phrases = optionPhrases(options, currency, (count) =>
    m.listing_composer_footer_wanted({ count }),
  );
  if (phrases.length === 0) {
    return m.listing_composer_footer_offers({ offered });
  }
  const summary = m.listing_composer_footer({
    offered,
    wanted: joinOptions(phrases),
  });
  return mode === "price_or_offer"
    ? `${summary} · ${m.listing_payment_open_to_offers_tag()}`
    : summary;
}

export function blockedReason(
  block: ReturnType<typeof composerBlock>,
  { emptyOption, ...ratio }: { unitSize: number; offered: number; emptyOption: number },
) {
  switch (block) {
    case "offered":
      return m.listing_composer_reason_offered();
    case "refused":
      return m.listing_composer_reason_refused();
    case "wants":
      return m.listing_composer_reason_wants();
    case "option_empty":
      return m.listing_composer_block_option_empty({ number: emptyOption });
    case "option_repeated":
      return m.listing_composer_block_option_repeat();
    case "range":
      return m.listing_composer_reason_range();
    case "range_too_many":
      return m.listing_composer_reason_range_too_many({
        max: MAX_RANGE_VALUES,
      });
    case "range_artist_unused":
      return m.listing_composer_reason_range_artist_unused();
    case "range_empty":
      return m.trade_error_listing_range_empty();
    case "range_duplicate":
      return m.listing_composer_reason_range_duplicate();
    case "range_repeated":
      return m.listing_composer_reason_range_repeated();
    case "choice":
      return m.listing_composer_reason_choice();
    case "choice_repeated":
      return m.listing_composer_reason_choice_repeated();
    case "exact_repeated":
      return m.listing_composer_reason_exact_repeated();
    case "ratio":
      return m.listing_composer_reason_ratio(ratio);
    case "note":
      return m.listing_composer_reason_note({ max: MAX_NOTE_LENGTH });
    case "payment_amount":
      return m.listing_composer_reason_payment_amount();
    case "payment_methods":
      return m.listing_composer_reason_payment_methods();
    case null:
      return null;
  }
}
