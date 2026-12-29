import { m } from "@/i18n/messages";
import { formatAmount, joinOptions, withPayment } from "@/lib/client/trade-listings";
import type {
  composerBlock,
  ListingFormValues,
  ListingFormWant,
} from "@/lib/universal/trade-listing-form";
import type { ListingOfferMode } from "@apollo/database/web/types";
import { MAX_NOTE_LENGTH } from "@apollo/trades/caps";
import { type SplitOption, stepPerTrade, totalWanted } from "@apollo/trades/composer";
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
 * The want side of the ratio: objekts or a price beside them, or a price
 * alone (a sale), with what one trade asks for, "2 + $3.00"; or `offers`:
 * no asking price, or several options, which trade at several ratios.
 */
export type RatioWant = { kind: "offers" } | { kind: "objekts" | "price"; text: string };

export function ratioWant(options: ListingFormValues["options"], currency: string): RatioWant {
  const text = wantedText(options, currency);
  if (text === null || options.length > 1) return { kind: "offers" };
  return { kind: totalWanted(options.flat()) > 0 ? "objekts" : "price", text };
}

// the price a claimer pays beside their objekts in each trade, null when the option has none
export function claimerPrice(wants: readonly ListingFormWant[], currency: string) {
  const amount = wants.find((want) => want.kind === "payment")?.amount;
  return amount === undefined ? null : priceText(amount, currency);
}

const objektRows = (wants: readonly ListingFormWant[]) =>
  wants.filter((want) => want.kind !== "payment");

/**
 * A listing's one option split into its trades (`closing`, from
 * closingTrades()), null for several options, or when no number of trades
 * fills it.
 */
export function ratioSplit(
  options: ListingFormValues["options"],
  closing: readonly number[] | undefined,
): SplitOption<ListingFormWant> | null {
  const [only, ...others] = options;
  const trades = closing?.[0];
  return only === undefined || trades === undefined || others.length > 0 || totalWanted(only) === 0
    ? null
    : { wants: only, trades };
}

/**
 * Whether the poster can step how much each trade brings. Several rows that
 * split only one way leave nothing to step: each trade brings them all.
 */
export function splitSteps(split: SplitOption<ListingFormWant>) {
  return (
    objektRows(split.wants).length === 1 ||
    ([1, -1] as const).some((delta) => stepPerTrade(split, delta) !== null)
  );
}

// how few trades fill one of the options, null when none does
function fewestTrades(
  options: ListingFormValues["options"],
  closing: readonly number[] | undefined,
) {
  const fills = options.flatMap((wants, option) =>
    totalWanted(wants) > 0 ? (closing?.[option] ?? []) : [],
  );
  return fills.length === 0 ? null : Math.min(...fills);
}

/**
 * What the ratio lets people do. `short` when the pool is too small for one
 * trade, or for all the poster needs.
 */
export type RatioNote = { text: string; short: boolean };

/**
 * What the ratio lets people do, and what the poster ends up with: trade
 * everything in one go, or a few at a time until the poster has what they
 * need (`closing`, how many trades fill each option) or their objekts run
 * out.
 */
export function ratioNote({
  offered,
  unitSize,
  want,
  options,
  closing,
}: {
  offered: number;
  unitSize: number | undefined;
  want: RatioWant;
  options: ListingFormValues["options"];
  closing: readonly number[] | undefined;
}): RatioNote {
  if (unitSize === undefined) {
    return { text: m.listing_composer_ratio_bundle({ offered }), short: false };
  }
  if (unitSize > offered) {
    return { text: m.listing_composer_reason_ratio({ unitSize, offered }), short: true };
  }
  const makes = Math.floor(offered / unitSize);
  // how many objekts a trade brings when there is one option
  const perTrade = totalWanted(options[0] ?? []);
  const split = ratioSplit(options, closing);
  if (split !== null) {
    const needed = perTrade * split.trades;
    if (split.trades > makes) {
      return {
        text: m.listing_composer_ratio_short({
          count: makes,
          get: makes * perTrade,
          needed,
          offered,
        }),
        short: true,
      };
    }
    const done =
      needed === 1
        ? m.listing_composer_ratio_done_one({ offered })
        : m.listing_composer_ratio_done({ count: split.trades, needed, offered });
    return {
      text:
        objektRows(split.wants).length > 1 ? `${m.listing_composer_ratio_rows()} ${done}` : done,
      short: false,
    };
  }
  const fewest = fewestTrades(options, closing);
  if (fewest !== null) {
    return fewest > makes
      ? { text: m.listing_composer_ratio_options_short({ count: makes, offered }), short: true }
      : { text: m.listing_composer_ratio_options(), short: false };
  }
  if (unitSize === offered) {
    return { text: m.listing_composer_ratio_held({ offered }), short: false };
  }
  return {
    text:
      want.kind === "objekts"
        ? m.listing_composer_ratio_open({ count: makes, get: makes * perTrade, offered })
        : m.listing_composer_ratio_times({ count: makes, offered }),
    short: false,
  };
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
    case "choice_need":
      return m.listing_composer_reason_choice_need();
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
