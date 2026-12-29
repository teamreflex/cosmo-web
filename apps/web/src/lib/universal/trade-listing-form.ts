import { toUiArtist, type ValidArtist } from "@apollo/cosmo/types/common";
import type { ListingOfferMode } from "@apollo/database/web/types";
import { creditTokens, neededWants } from "@apollo/trades/allocate";
import { MAX_NOTE_LENGTH } from "@apollo/trades/caps";
import {
  type ArtistValues,
  rangeArtistUnused,
  setRangeArtists,
  totalWanted,
} from "@apollo/trades/composer";
import {
  choiceRepeats,
  choicesDistinct,
  closingTrades,
  type editListingInputSchema,
  exactsDistinct,
  type ListingInput,
  listingInputSchema,
  optionKey,
  type OptionWant,
  rangesDistinct,
  takesWholePool,
} from "@apollo/trades/listing";
import {
  amountSchema,
  type ListingPayment,
  type PaymentTerms,
  toNumeric,
} from "@apollo/trades/payment";
import {
  collapseWholeGroup,
  MAX_RANGE_VALUES,
  type RangeFilter,
  rangeFilterSchema,
  rangeKey,
  rangesSchema,
} from "@apollo/trades/range";
import { isDistinct } from "@apollo/util";
import type { z } from "zod";
import type { Objekt } from "./objekt-conversion";
import type { cosmoSchema } from "./parsers";
import {
  hasRatio,
  isLiveTrade,
  type ListingFeedWant,
  type ListingOption,
  listingPaymentTerms,
  type ListingTrade,
  poolItems,
  type RangeCounts,
  receivedTotal,
  stillWanted,
  type TradeListing,
  wantMet,
} from "./trade-listings";

/**
 * The composer's form: the posting input as the composer edits it, before
 * the schema trims and lowercases it. Artists are held lowercase, as
 * listings store them.
 */
export type ListingFormValues = z.input<typeof listingInputSchema>;

// one option's want rows as the composer edits them
type ListingFormOption = ListingFormValues["options"][number];

export type ListingFormWant = ListingFormOption[number];

// one range of a range row, as the row's chips edit it
export type RangeFormFilter = Extract<ListingFormWant, { kind: "range" }>["ranges"][number];

/**
 * A new listing's starting terms, built outside the composer, with what its cards show: each
 * offered objekt's serial and collection, and the collections its want rows name.
 */
export type ListingDraft = {
  values: ListingFormValues;
  tokens: readonly {
    tokenId: number;
    serial: number;
    collection: Objekt.Collection;
  }[];
  collections: readonly Objekt.Collection[];
};

/**
 * Whether the composer posts a new listing, from an empty form or a draft, or replaces an open
 * one's terms, whose live `trades` count toward the new ones.
 */
export type ComposerMode =
  | { kind: "create"; draft?: ListingDraft }
  | { kind: "edit"; listing: TradeListing; trades: readonly ListingTrade[] };

/**
 * What the composer sends: the schema's input, which the server parses
 * again, so the payment goes back to the row or field it was typed in.
 */
export type ListingSubmission =
  | { kind: "create"; data: z.input<typeof listingInputSchema> }
  | { kind: "edit"; data: z.input<typeof editListingInputSchema> };

/**
 * A new listing's form. A trade takes one of the offered objekts until the poster says otherwise,
 * so nobody gives a whole pool for one objekt without choosing to, and the listing closes once it
 * has everything it asks for unless the poster unticks it.
 */
export const emptyListingForm: ListingFormValues = {
  offered: [],
  unitSize: 1,
  maxUnits: undefined,
  trades: [1],
  options: [[]],
  note: "",
};

// how the composer sets a field: it dirties the form, and checks it again once a post was tried
export function dirtyOptions(form: { formState: { isSubmitted: boolean } }) {
  return { shouldDirty: true, shouldValidate: form.formState.isSubmitted };
}

/**
 * A listing's current terms as the composer's starting values: its pool, not the objekts that left it, its options' rows, and its unit size, or a buy listing's most units. A listing that trades everything it offers starts at that number rather than as a bundle, so objekts added in the edit only join its one trade when the poster asks for all of them. The unit size isn't held to the pool: tokens sent in a live trade leave the pool while that trade keeps the listing open, which can leave fewer than a trade takes, and Save waits for the poster to lower the ratio or add objekts (composerBlock()). The claimer's payment comes back as the last want row of each option that asks for it, and the poster's as `offeredPayment`, with no amount when it only takes offers. A listing that closes once it has everything it asks for starts from what it still needs (stillToGet()), and one that never had a ratio (hasRatio(), against everything it has offered), which closes on its own, from a new listing's setting for the ratio it may get.
 */
export function listingToFormValues(
  listing: Pick<TradeListing, "items" | "options" | "note" | "units">,
): ListingFormValues {
  const { units } = listing;
  const ratio = units.kind === "pool" && hasRatio(units.unitSize, listing.items.length);
  const closes = closesWhenDone(listing.options);
  const options = stillToGet(listing.options);
  return {
    offered: poolItems(listing).map(({ tokenId }) => ({ tokenId })),
    unitSize: units.kind === "pool" ? units.unitSize : undefined,
    maxUnits: units.kind === "buy" ? units.maxUnits : undefined,
    trades: closes || !ratio ? options.map(({ trades }) => trades) : undefined,
    ...paymentFormFields(options, listingPaymentTerms(options), ({ wants }) => formWants(wants)),
    note: listing.note ?? "",
  };
}

// whether a stored listing closes once it has everything it asks for
function closesWhenDone(options: TradeListing["options"]) {
  return options.some(({ wants }) => wants.some(({ goal }) => goal !== null));
}

/**
 * An option's stored want rows as the form edits them. An "any of" row with one collection left may
 * ask for the same version of it as another row, and the schema takes one exact row for those, so
 * they become one.
 */
function formWants(wants: readonly ListingFeedWant[]) {
  const rows = Map.groupBy(wants.map(formWant), (row) =>
    row.kind === "exact" ? `${row.version ?? null} ${row.slug}` : row,
  );
  return [...rows.values()].flatMap((same): ListingFormWant[] => {
    const [row] = same;
    if (row === undefined) return [];
    return [row.kind === "exact" ? { ...row, count: totalWanted(same) } : row];
  });
}

// a stored want row as the form edits it, an "any of" row with one collection left as an exact one
function formWant(want: ListingFeedWant): ListingFormWant {
  switch (want.kind) {
    case "exact":
      return {
        kind: "exact",
        slug: want.objekt.slug,
        count: want.count,
        version: want.version,
      };
    case "range":
      return { kind: "range", ranges: want.ranges, count: want.count, version: want.version };
    case "choice": {
      const options = want.options.map(({ slug, version }) => ({ slug, version }));
      const [only, ...others] = options;
      return only !== undefined && others.length === 0
        ? { kind: "exact", ...only, count: want.count }
        : { kind: "choice", options, count: want.count };
    }
  }
}

/**
 * What a listing still needs, as an edit starts from: its options (stillWanted()), each with how
 * many more trades fill it, or one each on a listing that takes them for as long as its pool lasts.
 * A listing that has all of an option only waits for its last trades, so its edit starts from an
 * empty option, with only what the poster pays on top.
 */
function stillToGet(options: readonly ListingOption<ListingFeedWant>[]) {
  if (options.some(({ wants }) => wants.some(wantMet))) {
    const payment = options[0]?.payment ?? null;
    return [{ wants: [], payment: payment?.side === "from" ? payment : null, trades: 1 }];
  }
  return stillWanted(options).map((option) => ({
    ...option,
    // nothing fills an option of a payment alone, which has no rows
    trades:
      option.wants.length === 0
        ? 1
        : Math.min(
            ...option.wants.map(({ count, goal }) =>
              goal === null ? 1 : Math.floor((goal.needed - goal.received) / count),
            ),
          ),
  }));
}

/**
 * Whether the composer's row counts say what the poster needs in all, across every trade, rather
 * than what each trade asks for: always while everything goes in one trade, and with a ratio while
 * the listing closes once it has it all.
 */
export function countsTotals({
  offered,
  unitSize,
  maxUnits,
  trades,
}: Pick<ListingFormValues, "unitSize" | "maxUnits" | "trades"> & { offered: number }) {
  return maxUnits === undefined && (trades !== undefined || takesWholePool({ offered, unitSize }));
}

/**
 * How many trades the listing can make, or null for one that trades its whole pool at once or buys,
 * which say so themselves: as many as its pool makes, and on one that closes once it has all of an option, no
 * more than leave every option one short and then fill one, unless an option asks for a payment
 * alone, which nothing fills.
 */
export function mostTrades({
  offered,
  unitSize,
  maxUnits,
  trades,
  options,
}: Pick<ListingFormValues, "offered" | "unitSize" | "maxUnits" | "trades" | "options">) {
  const terms = { offered: offered.length, unitSize, maxUnits, trades };
  if (
    unitSize === undefined ||
    maxUnits !== undefined ||
    (takesWholePool(terms) && closingTrades(terms) === undefined)
  ) {
    return null;
  }
  const makes = Math.floor(offered.length / unitSize);
  return trades === undefined || options.some((wants) => totalWanted(wants) === 0)
    ? makes
    : Math.min(
        makes,
        trades.reduce((sum, count) => sum + count - 1, 1),
      );
}

/**
 * The options and payment as the form holds them: each option's objekt rows as `objektRows` turns them, then the claimer's payment row when the option asks for it, the poster's as `offeredPayment` from the first option, which carries it on every option, and the terms the payment strip edits.
 */
function paymentFormFields<TOption extends { payment: ListingPayment | null }>(
  options: readonly TOption[],
  terms: Pick<PaymentTerms, "currency" | "methods" | "mode"> | null,
  objektRows: (option: TOption) => ListingFormWant[],
) {
  const onTop = options[0]?.payment;
  return {
    options: options.map((option) => [
      ...objektRows(option),
      ...(option.payment?.side === "to" ? [paymentWant(option.payment.amount)] : []),
    ]),
    offeredPayment:
      onTop?.side === "from"
        ? onTop.amount === null
          ? {}
          : { amount: toNumeric(onTop.amount) }
        : undefined,
    payment:
      terms === null
        ? undefined
        : {
            currency: terms.currency,
            methods: terms.methods,
            mode: terms.mode,
          },
  };
}

// the claimer's payment row, with no amount when the listing only takes offers
function paymentWant(amount: number | null): ListingFormWant {
  return amount === null ? { kind: "payment" } : { kind: "payment", amount: toNumeric(amount) };
}

/**
 * The amounts of the claimer's payment rows as typed, one per option that
 * asks for it, in option order. A row has no amount when the listing only
 * takes offers.
 */
export function claimerAmounts(options: readonly (readonly ListingFormWant[])[]) {
  return options.flatMap((wants) =>
    wants.flatMap((want) => (want.kind === "payment" ? [want.amount] : [])),
  );
}

/**
 * Whether the form has a payment on either side: a claimer's row in any
 * option, or the poster's on top.
 */
export function hasFormPayment(values: Pick<ListingFormValues, "options" | "offeredPayment">) {
  return claimerAmounts(values.options).length > 0 || values.offeredPayment !== undefined;
}

// the payment's amounts as the form holds them, and the listing's offer mode
type PaymentPricing = {
  amounts: (string | undefined)[];
  mode: ListingOfferMode;
};

/**
 * The payment's amounts, one per option asking for the claimer's payment or
 * the poster's one, and the listing's offer mode once an amount or "Open to
 * offers" changes: closed, each amount is a fixed price; open, each is an
 * asking price, and when every one is empty there is no asking price, so
 * the listing only takes offers. An empty amount beside a typed one stays
 * empty, which Post refuses until it reads.
 */
export function paymentPricing(amounts: readonly string[], openToOffers: boolean): PaymentPricing {
  if (!openToOffers) return { amounts: [...amounts], mode: "price_only" };
  return amounts.every((amount) => amount.trim() === "")
    ? { amounts: amounts.map(() => undefined), mode: "offer_only" }
    : { amounts: [...amounts], mode: "price_or_offer" };
}

// whether the form's offer mode takes offers: a payment starts at a fixed price, with no mode yet
export function offersOpen(mode: ListingOfferMode | undefined) {
  return (mode ?? "price_only") !== "price_only";
}

/**
 * How many of the offered objekts one trade takes: with no unit size, a bundle, every one of them,
 * as the schema reads the form. None while nothing is offered, whatever unit size the form holds.
 */
export function formUnitSize({
  offered,
  unitSize,
}: Pick<ListingFormValues, "offered" | "unitSize">) {
  return offered.length === 0 ? 0 : (unitSize ?? offered.length);
}

/**
 * The unit size once the form offers `offered` objekts. A bundle has none, so it takes the whole
 * pool however the pool changes. A ratio keeps its size as the pool grows and is held to a smaller
 * one, but never below one objekt, so emptying the pool and filling it again keeps it a ratio.
 */
export function followUnitSize(unitSize: number | undefined, offered: number) {
  return unitSize === undefined ? undefined : Math.min(unitSize, Math.max(offered, 1));
}

/**
 * The form's units once its objekts or the poster's payment change. A payment with no objekts buys:
 * it has no unit size, which the schema refuses there, and keeps the most units it had or starts at
 * one. Anything else buys nothing, and a listing that stops buying starts from a new one's unit size.
 */
export function followUnits({
  unitSize,
  maxUnits,
  offered,
  offeredPayment,
}: Pick<ListingFormValues, "unitSize" | "maxUnits" | "offered" | "offeredPayment">): Pick<
  ListingFormValues,
  "unitSize" | "maxUnits"
> {
  if (offered.length === 0 && offeredPayment !== undefined) {
    return { unitSize: undefined, maxUnits: maxUnits ?? 1 };
  }
  return {
    unitSize: maxUnits === undefined ? unitSize : emptyListingForm.unitSize,
    maxUnits: undefined,
  };
}

/**
 * What the composer sends once the schema has checked its values: new
 * terms, or the same terms for the listing being edited. A range naming
 * one artist's whole roster goes as that artist (collapseWholeGroup), after
 * the picking, so picking more members afterwards never runs into it. The
 * units go back as the unit size, or a buy listing's most units. The
 * claimer's payment goes back as the last want row of each option that
 * asks for it and the poster's as `offeredPayment`, with its amount at two
 * decimals.
 */
export function formValuesToInput(
  { payment, options, units, closes, ...values }: ListingInput,
  mode: ComposerMode,
  rosters: ReadonlyMap<string, readonly string[]>,
): ListingSubmission {
  const terms = {
    ...values,
    ...(units.kind === "pool" ? { unitSize: units.unitSize } : { maxUnits: units.maxUnits }),
    // an option of a payment alone, or of the one trade that takes the whole pool, has none of its own
    ...(closes && { trades: options.map(({ trades }) => trades ?? 1) }),
    ...paymentFormFields(options, payment, (option) =>
      option.wants.map((want) =>
        want.kind === "range" ? { ...want, ranges: collapseRanges(want.ranges, rosters) } : want,
      ),
    ),
  };
  return mode.kind === "create"
    ? { kind: "create", data: terms }
    : {
        kind: "edit",
        data: {
          ...terms,
          listingId: mode.listing.id,
          received: receivedTotal(mode.listing.options),
        },
      };
}

/**
 * Whether saving `values` leaves one of the edited listing's live trades out of what the poster
 * still needs (creditTokens()): it brings objekts, but not everything one trade now has to. A
 * listing that closes once it has everything keeps needing one trade when that trade takes the
 * whole pool, as the server saves it (keepNeeds()).
 */
export function leavesTradeOut(
  values: ListingFormValues,
  { listing, trades }: Pick<Extract<ComposerMode, { kind: "edit" }>, "listing" | "trades">,
) {
  const terms = listingInputSchema.safeParse(values);
  if (!terms.success) return false;
  const fallback = terms.data.closes && closesWhenDone(listing.options) ? 1 : null;
  const needs = terms.data.options.map((option) =>
    neededWants(option.wants, option.trades ?? fallback),
  );
  if (needs.every((wants) => wants.length === 0)) return false;
  const live = trades.flatMap((trade) =>
    isLiveTrade(trade) && trade.given.length > 0
      ? [{ option: trade.option, tokens: trade.given }]
      : [],
  );
  const credited = new Set(creditTokens(needs, live).map(({ tokenId }) => tokenId));
  return !live.every(({ tokens }) => tokens.some(({ tokenId }) => credited.has(tokenId)));
}

type ChipColumns = Pick<
  z.infer<typeof cosmoSchema>,
  "member" | "collectionNo" | "season" | "class" | "on_offline"
>;

/**
 * A range in the shape its filter chips read, with the stored artists
 * turned back into the pickers' ids ("triples" reads "tripleS"). They sit in
 * `artists`, apart from the objekt filters' single `artist`, so a chip
 * sharing those filters' setter can't narrow the row to one artist.
 */
export type RangeChipFilters = ChipColumns & { artists: ValidArtist[] };

export function rangeToChipFilters(filter: RangeFormFilter): RangeChipFilters {
  return {
    artists: (filter.artist ?? []).flatMap((artist) => toUiArtist(artist) ?? []),
    member: filter.member ?? [],
    collectionNo: filter.collectionNo ?? [],
    season: filter.season ?? [],
    class: filter.class ?? [],
    on_offline: filter.on_offline ?? [],
  };
}

/**
 * A filter chip's change applied to a range. Only the columns the
 * change names move. New artists go through setRangeArtists() first, with
 * `values` saying what each artist has, so a removed artist takes its
 * values with it.
 */
export function applyChipUpdate(
  filter: RangeFormFilter,
  update: Partial<RangeChipFilters>,
  values: ArtistValues,
): RangeFormFilter {
  const next =
    update.artists === undefined ? filter : setRangeArtists(filter, update.artists, values);

  return {
    ...next,
    ...("member" in update && { member: update.member ?? [] }),
    ...("collectionNo" in update && {
      collectionNo: update.collectionNo ?? [],
    }),
    ...("season" in update && { season: update.season ?? [] }),
    ...("class" in update && { class: update.class ?? [] }),
    ...("on_offline" in update && { on_offline: update.on_offline ?? [] }),
  };
}

/**
 * Whether a range narrows at least one column, which the schema requires.
 */
export function rangeIsNarrowed(filter: RangeFormFilter) {
  return Object.values(filter).some((values) => values.length > 0);
}

/**
 * Whether a column of a range holds more values than the schema takes.
 */
export function rangeOverCap(filter: RangeFormFilter) {
  return Object.values(filter).some((values) => values.length > MAX_RANGE_VALUES);
}

/**
 * A range row's ranges as the schema reads them, which its match count is
 * keyed by, or null while the schema refuses them.
 */
export function parsedRanges(ranges: readonly RangeFormFilter[]) {
  const parsed = rangesSchema.safeParse(ranges);
  return parsed.success ? parsed.data : null;
}

/**
 * The ranges as they're sent: one naming an artist's whole roster goes as
 * that artist (collapseWholeGroup()), so the two read as the same range.
 */
function collapseRanges(
  ranges: readonly RangeFilter[],
  rosters: ReadonlyMap<string, readonly string[]>,
) {
  return ranges.map((filter) => collapseWholeGroup(filter, rosters));
}

/**
 * Why a payment on either side holds Post back: an amount the schema
 * refuses, among the claimer's rows or the poster's, or no method picked.
 * Null without a payment. A listing that only takes offers has no amounts
 * to check, and only it leaves an amount out (paymentPricing()).
 */
function paymentBlock(values: Pick<ListingFormValues, "options" | "offeredPayment" | "payment">) {
  if (!hasFormPayment(values)) return null;
  const amounts = [
    ...claimerAmounts(values.options),
    ...(values.offeredPayment === undefined ? [] : [values.offeredPayment.amount]),
  ];
  if (
    amounts.some((amount) =>
      amount === undefined ? false : !amountSchema.safeParse(amount).success,
    )
  ) {
    return "payment_amount";
  }
  return (values.payment?.methods.length ?? 0) === 0 ? "payment_methods" : null;
}

// a row's ranges as they'll be sent, leaving out any the schema refuses
function sentRanges(
  ranges: readonly RangeFormFilter[],
  rosters: ReadonlyMap<string, readonly string[]>,
) {
  return collapseRanges(
    ranges.flatMap((filter) => {
      const parsed = rangeFilterSchema.safeParse(filter);
      return parsed.success ? [parsed.data] : [];
    }),
    rosters,
  );
}

/**
 * Why the rows naming collections hold Post back: an "any of" row naming
 * fewer than two, or the same set or one collection asked for twice in the
 * same version in one option.
 */
function namedBlock(options: ListingFormValues["options"]) {
  const choices = options.map((wants) =>
    wants.flatMap((want) => (want.kind === "choice" ? [want] : [])),
  );
  if (choices.flat().some((want) => want.options.length < 2)) return "choice";
  if (!choices.every(choicesDistinct)) return "choice_repeated";
  const exacts = options.map((wants) =>
    wants.flatMap((want) => (want.kind === "exact" ? [want] : [])),
  );
  return exacts.every(exactsDistinct) ? null : "exact_repeated";
}

/**
 * Why the composer holds Post and Save back, for what it can tell before
 * the server refuses it, in the order the form reads. A listing offers
 * objekts unless it buys (`maxUnits`). `refused` counts the offered
 * objekts the poster can't offer right now. Every option needs a
 * row (`wants` for a listing's one option, `option_empty` for one of
 * several, which the composer names), and no two may ask for the same
 * thing. Each range of a range row follows the schema's rules, and one
 * narrowing members needs one of each of its artists' members
 * (rangeArtistUnused(), against `rosters`). `rangeMatches` holds how many
 * collections the range rows cover, where known: a range that covers none
 * can't be posted, and a row still being counted doesn't hold Post back.
 * Ranges are compared as they'll be sent (collapseRanges()): no row holds
 * one range twice, and no two rows of an option hold the same ranges. An
 * "any of" row needs two collections, and no two rows of an option may
 * name the same ones; the row itself stops at MAX_CHOICE_OPTIONS and never
 * names one twice. On a listing that closes once it has everything it asks
 * for, such a row takes one of each at most. `unitSize` is the form's, which
 * an edit prefills unchanged even when the pool has fallen below it. A
 * payment on either side needs an amount the schema takes and at least one
 * method.
 */
export function composerBlock({
  offered,
  refused,
  options,
  offeredPayment,
  payment,
  unitSize,
  maxUnits,
  trades,
  rangeMatches,
  rosters,
  note,
}: {
  offered: number;
  refused: number;
  options: ListingFormValues["options"];
  offeredPayment: ListingFormValues["offeredPayment"];
  payment: ListingFormValues["payment"];
  unitSize: number | undefined;
  maxUnits: number | undefined;
  trades: ListingFormValues["trades"];
  rangeMatches: readonly (RangeCounts | undefined)[];
  rosters: ReadonlyMap<string, readonly string[]>;
  note: string;
}) {
  if (offered === 0 && maxUnits === undefined) return "offered";
  if (refused > 0) return "refused";
  if (options.some((wants) => wants.length === 0)) {
    return options.length === 1 ? "wants" : "option_empty";
  }
  const unpaid = paymentBlock({ options, offeredPayment, payment });
  if (unpaid !== null) return unpaid;
  const rows = options.map((wants) =>
    wants.flatMap((want) => (want.kind === "range" ? [want] : [])),
  );
  // every range of every range row of every option
  const ranges = rows.flat().flatMap((row) => row.ranges);
  if (!ranges.every(rangeIsNarrowed)) return "range";
  if (ranges.some(rangeOverCap)) return "range_too_many";
  if (ranges.some((filter) => rangeArtistUnused(filter, rosters))) {
    return "range_artist_unused";
  }
  if (rangeMatches.some((counts) => counts?.perRange.includes(0))) {
    return "range_empty";
  }
  const sent = rows.map((option) =>
    option.map((row) => ({ version: row.version, ranges: sentRanges(row.ranges, rosters) })),
  );
  if (sent.flat().some((row) => !isDistinct(row.ranges.map(rangeKey)))) {
    return "range_duplicate";
  }
  if (!sent.every(rangesDistinct)) return "range_repeated";
  const named = namedBlock(options);
  if (named !== null) return named;
  const closing = closingTrades({ offered, unitSize, maxUnits, trades });
  if (
    options.some((wants, option) =>
      wants.some((want) => choiceRepeats(want, closing?.[option] ?? 0)),
    )
  ) {
    return "choice_need";
  }
  /**
   * Two options asking for the same thing, compared as the schema compares
   * them (optionKey()): slugs and amounts as it reads them, ranges as
   * they'll be sent. Every amount here reads, or paymentBlock() held it back.
   */
  if (
    !isDistinct(
      options.map((wants) =>
        optionKey(
          wants.map((want): OptionWant => {
            switch (want.kind) {
              case "exact":
                return {
                  ...want,
                  version: want.version ?? null,
                  slug: want.slug.trim().toLowerCase(),
                };
              case "choice":
                return {
                  ...want,
                  options: want.options.map(({ slug, version }) => ({
                    slug: slug.trim().toLowerCase(),
                    version: version ?? null,
                  })),
                };
              case "range":
                return {
                  ...want,
                  version: want.version ?? null,
                  ranges: sentRanges(want.ranges, rosters),
                };
              case "payment":
                return {
                  kind: want.kind,
                  amount: amountSchema.safeParse(want.amount).data,
                };
            }
          }),
        ),
      ),
    )
  ) {
    return "option_repeated";
  }
  if (unitSize !== undefined && unitSize > offered) return "ratio";
  if (note.trim().length > MAX_NOTE_LENGTH) return "note";
  return null;
}
