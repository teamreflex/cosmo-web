import type { PickerScope } from "@/components/objekt-picker/picker-filters";
import { m } from "@/i18n/messages";
import { getLocale } from "@/i18n/runtime";
import { artistName, type Objekt } from "@/lib/universal/objekt-conversion";
import type { ListingDraft } from "@/lib/universal/trade-listing-form";
import {
  type ChoiceGiven,
  type ClosedListingState,
  type CounterDiff,
  hasRatio,
  type ListingFeedWant,
  listingPaymentTerms,
  type ListingPick,
  type ListingSize,
  openChoices,
  type PoolAvailability,
  type PoolStanding,
  type TokenRefusalReason,
  type TradeListing,
  type TradeRatio,
  type WantMatch,
  wantMet,
} from "@/lib/universal/trade-listings";
import type { TradeNamedItem, TradePartyName } from "@/lib/universal/trades";
import type { ObjektVersion } from "@apollo/cosmo/reprints";
import { toUiArtist, type ValidArtist, validOnlineTypes } from "@apollo/cosmo/types/common";
import { type PaymentMethod, paymentMethods, type TradeSide } from "@apollo/database/web/types";
import { rangeSummaryColumns, totalWanted } from "@apollo/trades/composer";
import { heldTokenRefusal, type TokenFlags } from "@apollo/trades/holdings";
import type { ListingUnits } from "@apollo/trades/lifecycle";
import { type ListingType, listingTypesOf } from "@apollo/trades/listing";
import { formatPayment, type ListingPayment } from "@apollo/trades/payment";
import { hasBidiControl, type ObjektAttributes, type RangeFilter } from "@apollo/trades/range";
import { accountName } from "@apollo/util";

/**
 * The poster as the listing page names them: their COSMO username, else
 * their Apollo username, else "Deleted user".
 */
export function posterName(listing: Pick<TradeListing, "poster" | "cosmoUsername">) {
  const name = listing.cosmoUsername ?? listing.poster?.username;
  return name === undefined ? m.common_deleted_user() : `@${accountName(name)}`;
}

/**
 * A party as the trade page names them, as posterName() names a poster.
 */
export function partyName(party: TradePartyName) {
  return posterName({ poster: party.user, cosmoUsername: party.cosmoUsername });
}

/**
 * An amount in minor units, in its own currency with two decimals and
 * never converted, "$3.00".
 */
export function formatAmount(amount: number, currency: string) {
  return formatPayment(amount, currency, getLocale());
}

/**
 * What a counter on a listing changes against its offer (counterDiff()), worded for display: the
 * objekts it adds and drops across both sides by name, how many units it takes and its amount per
 * unit, each empty or null when kept. An objekt `name` doesn't know is left out.
 */
export function describeCounterDiff(
  diff: CounterDiff | null,
  name: (tokenId: number) => string | undefined,
  currency: string | null,
) {
  const changed = (part: "added" | "removed") =>
    [diff?.picks, diff?.given]
      .flatMap((change) => change?.[part] ?? [])
      .flatMap((tokenId) => name(tokenId) ?? [])
      .join(", ");
  const amount = diff?.amount ?? null;
  return {
    added: changed("added"),
    removed: changed("removed"),
    units: diff?.units ?? null,
    amount:
      amount === null || amount.before === null || amount.after === null || currency === null
        ? null
        : {
            before: formatAmount(amount.before, currency),
            after: formatAmount(amount.after, currency),
          },
  };
}

/**
 * A listing's payment as one phrase in its own currency: its price,
 * "$3.00", the price and that it takes offers, "$3.00 · open to offers",
 * or "Make an offer" when it has no asking price. A `closed` listing takes
 * no more offers, so it reads its price alone, or "No asking price".
 */
export function askingPriceText(
  payment: Pick<ListingPayment, "mode" | "amount" | "currency">,
  closed = false,
) {
  if (payment.amount === null) {
    return closed ? m.listing_payment_no_asking_price() : m.listing_payment_offer_only();
  }
  const price = formatAmount(payment.amount, payment.currency);
  return payment.mode === "price_or_offer" && !closed
    ? `${price} · ${m.listing_payment_open_to_offers_tag()}`
    : price;
}

/**
 * One side of an offer's terms: its objekt count, "$2.50" for a payment
 * alone, or "1 + $2.50".
 */
export function offerSideText(count: number, payment: { amount: number; currency: string } | null) {
  if (payment === null) return m.offer_terms_count({ count });
  const amount = formatAmount(payment.amount, payment.currency);
  return count === 0 ? amount : m.offer_terms_with_payment({ count, amount });
}

/**
 * A payment method's name, "PayPal F&F".
 */
export function paymentMethodLabel(method: PaymentMethod) {
  return paymentMethodLabels[method]();
}

const paymentMethodLabels = {
  paypal_ff: m.payment_method_paypal_ff,
  paypal_gs: m.payment_method_paypal_gs,
  wise: m.payment_method_wise,
  bank_transfer: m.payment_method_bank_transfer,
  promptpay: m.payment_method_promptpay,
  kakaopay: m.payment_method_kakaopay,
  toss: m.payment_method_toss,
  gcash: m.payment_method_gcash,
  alipay: m.payment_method_alipay,
  wechat_pay: m.payment_method_wechat_pay,
  venmo: m.payment_method_venmo,
  cashapp: m.payment_method_cashapp,
  other: m.payment_method_other,
} satisfies Record<PaymentMethod, () => string>;

/**
 * The methods a payment may arrive by, in the list's order, "PayPal F&F,
 * Wise".
 */
export function paymentMethodsText(methods: readonly PaymentMethod[]) {
  return paymentMethods
    .filter((method) => methods.includes(method))
    .map(paymentMethodLabel)
    .join(", ");
}

// whether an offer names its amount: the listing takes offers on its payment, the claimer's or a buy listing's
export function takesAmount(listing: { payment: Pick<ListingPayment, "mode"> | null }) {
  return listing.payment !== null && listing.payment.mode !== "price_only";
}

// an objekt the listing page or the counter sheet shows, as an offer's dialogs and refusals name it
export function namedItem(item: {
  tokenId: number;
  serial: number | null;
  isReprint: boolean;
  collection: Objekt.Collection | null;
  attributes: Pick<ObjektAttributes, "slug">;
}): TradeNamedItem {
  return {
    tokenId: item.tokenId,
    slug: item.attributes.slug,
    serial: item.serial,
    isReprint: item.isReprint,
    collection: item.collection,
  };
}

/**
 * An objekt's short name, "Atom02 HeeJin 201Z". Without its collection the
 * number comes from the copied slug.
 */
export function objektName(collection: Objekt.Collection | null, attributes: ObjektAttributes) {
  return `${attributes.season} ${attributes.member} ${collectionNumber(collection, attributes)}`;
}

/**
 * An objekt's name on a chip, member first, "HeeJin Atom02 201Z".
 */
export function chipObjektName(collection: Objekt.Collection | null, attributes: ObjektAttributes) {
  return `${attributes.member} ${attributes.season} ${collectionNumber(collection, attributes)}`;
}

/**
 * A collection's number, "201Z". Without its collection it comes from the
 * copied slug.
 */
export function collectionNumber(
  collection: Objekt.Collection | null,
  attributes: ObjektAttributes,
) {
  return collection?.collectionNo ?? attributes.slug.split("-").at(-1)?.toUpperCase() ?? "";
}

/**
 * Several offered objekts as a feed row names them, with objekts of one
 * season and member under a single name: "Atom01 HeeJin 101Z, 102Z".
 */
export function offeredNames(
  items: readonly {
    collection: Objekt.Collection | null;
    attributes: ObjektAttributes;
  }[],
) {
  const groups = new Map<string, Set<string>>();
  for (const { collection, attributes } of items) {
    const prefix = `${attributes.season} ${attributes.member}`;
    const numbers = groups.get(prefix) ?? new Set();
    groups.set(prefix, numbers.add(collectionNumber(collection, attributes)));
  }
  return [...groups].map(([prefix, numbers]) => `${prefix} ${[...numbers].join(", ")}`).join(", ");
}

/**
 * A count in the reader's locale, "6,596".
 */
export function formatCount(count: number) {
  return new Intl.NumberFormat(getLocale()).format(count);
}

/**
 * A range row's narrowed values, "Atom02 · ARTMS · First", each range's
 * joined by "or". Several values in one column read "Atom02 / Binary01".
 * Posting refuses bidi controls, and a stored value holding one sits in its
 * own isolate, so it can't reorder the values beside it. A non-breaking
 * space before each "·" keeps it off the start of a wrapped line.
 */
export function rangeLabel(ranges: readonly RangeFilter[]) {
  return ranges
    .map((filter) =>
      joinColumns(
        rangeSummaryColumns(filter, {
          artist: artistName,
          onOffline: onOfflineLabel,
        }),
      ),
    )
    .join(` ${m.listing_range_or()} `);
}

/**
 * Range columns as one line, as `rangeLabel` describes.
 */
function joinColumns(columns: readonly (readonly string[])[]) {
  return columns
    .filter((values) => values.length > 0)
    .map((values) =>
      values.map((value) => (hasBidiControl(value) ? `\u2068${value}\u2069` : value)).join(" / "),
    )
    .join("\u00a0· ");
}

/**
 * A stored on/offline value as the filters name it.
 */
export function onOfflineLabel(value: string) {
  return value === "online" ? m.filter_online_digital() : m.filter_online_physical();
}

/**
 * What a want row asks for, without its count. An "any of" row reads as
 * how many collections it takes, "Any of 4 collections", leaving which
 * they are to the cards under it.
 */
export function wantLabel(want: ListingFeedWant) {
  switch (want.kind) {
    case "exact":
      return objektName(want.collection, want.objekt);
    case "range":
      return rangeLabel(want.ranges);
    case "choice":
      return m.listing_want_any_of_count({ count: want.options.length });
  }
}

/**
 * The only version a want row takes, in the composer's words.
 */
export function versionLabel(version: ObjektVersion) {
  return version === "reprint" ? m.listing_version_reprint() : m.listing_version_original();
}

/**
 * A want row with its count, "5× Atom02 · ARTMS · First", and the version
 * it's held to, "1× Atom01 JinSoul 316Z (RS only)".
 */
function wantText(want: ListingFeedWant) {
  const text = `${want.count}× ${wantLabel(want)}`;
  // an "any of" row's collections each have their own, and aren't named here
  return want.kind === "choice" || want.version === null
    ? text
    : `${text} (${versionLabel(want.version)})`;
}

/**
 * How far a want row has got on a listing that closes once it has everything it asks for: how many
 * it needs while more than one trade fills it, how many are left once trades hold some, that they
 * hold the rest, or how many the poster received once they have them or the listing is `closed`.
 * Null while there is nothing to say, as on a row without a goal.
 */
export function wantProgressText(want: Pick<ListingFeedWant, "count" | "goal">, closed: boolean) {
  if (want.goal === null) return null;
  const { needed, received, taken } = want.goal;
  if (closed || wantMet(want)) {
    if (received === 0) return null;
    return needed === 1
      ? m.listing_want_received()
      : m.listing_want_received_count({ received, needed });
  }
  const left = needed - taken;
  if (left < want.count) return m.listing_composer_pill_live();
  if (taken > 0) return m.listing_want_left({ left, needed });
  return needed > want.count ? m.listing_want_needed({ count: needed }) : null;
}

/**
 * Where one collection of an "any of" row stands, on a listing that takes each once and has been
 * given some of them, or null when there is nothing to say.
 */
export function choiceStandingText(
  want: Extract<ListingFeedWant, { kind: "choice" }>,
  given: ChoiceGiven,
  closed: boolean,
) {
  switch (given) {
    case "received":
      return m.listing_want_received();
    case "in_trade":
      return m.listing_composer_pill_live();
    case null:
      return closed || wantMet(want) || want.options.every((option) => option.given === null)
        ? null
        : m.listing_want_open();
  }
}

/**
 * Every want row in posted order, as one line.
 */
function wantsSummary(wants: readonly ListingFeedWant[]) {
  return wants.map(wantText).join(", ");
}

type OptionShown = {
  wants: readonly ListingFeedWant[];
  payment: ListingPayment | null;
};

// the claimer's payment beside an option's rows: its price, or "your offer" with no asking price, which a closed listing leaves out
function priceBeside(payment: ListingPayment | null, closed: boolean) {
  if (payment?.side !== "to") return null;
  if (payment.amount !== null) return askingPriceText(payment, closed);
  return closed ? null : m.listing_payment_your_offer();
}

/**
 * One of a listing's options as a short phrase: its objekt rows as
 * askingTitle() reads them, the claimer's payment added, "1 objekt +
 * $1.00" or, with no asking price, "1 objekt + your offer", or the payment
 * alone, "$3.00". A `closed` listing words its payment as askingPriceText()
 * does for one.
 */
export function optionTitle(option: OptionShown, closed = false) {
  if (option.wants.length === 0) {
    return option.payment?.side === "to" ? askingPriceText(option.payment, closed) : "";
  }
  return withPriceBeside(askingTitle(option.wants), option.payment, closed);
}

function withPriceBeside(rows: string, payment: ListingPayment | null, closed: boolean) {
  const price = priceBeside(payment, closed);
  return price === null ? rows : withPayment(rows, price);
}

// a side's objekts with its payment added, "1 objekt + $3.00"
export function withPayment(text: string, price: string) {
  return `${text} + ${price}`;
}

/**
 * Every option's title (optionTitle()), each told apart from the others:
 * options whose titles read alike, "6 objekts" twice, name their rows
 * instead (wantsSummary()).
 */
export function optionTitles(options: readonly OptionShown[], closed = false) {
  const titles = options.map((option) => optionTitle(option, closed));
  return options.map((option, index) => {
    const title = titles[index] ?? "";
    return titles.indexOf(title) === titles.lastIndexOf(title) || option.wants.length === 0
      ? title
      : withPriceBeside(wantsSummary(option.wants), option.payment, closed);
  });
}

/**
 * Phrases for a listing's options joined as alternatives, "2 objekts or
 * $3.00".
 */
export function joinOptions(phrases: readonly string[]) {
  return phrases.join(` ${m.listing_option_or()} `);
}

/**
 * What a feed row's Asking column is titled: its one row as wantLabel()
 * reads it, a range by its narrowed values, "Atom02 · KimLip · First", else
 * how many objekts its rows ask for, as Offering titles several.
 */
function askingTitle(wants: readonly ListingFeedWant[]) {
  const [only] = wants;
  if (only !== undefined && wants.length === 1) {
    return wantLabel(only);
  }
  return m.market_listings_objekts({ count: totalWanted(wants) });
}

/**
 * How many rows of each kind a listing asks for, as the Looking for heading
 * sums them up: "1 range · 1 exact · 1 any of · 1 payment", the payment
 * when the claimer sends one.
 */
export function wantKindsSummary(
  wants: readonly ListingFeedWant[],
  payment: ListingPayment | null,
) {
  const count = (kind: ListingFeedWant["kind"]) =>
    wants.filter((want) => want.kind === kind).length;
  const ranges = count("range");
  const exact = count("exact");
  const choices = count("choice");
  // a sale's heading already names its price
  const payments = payment?.side === "to" && wants.length > 0 ? 1 : 0;
  return [
    ranges > 0 && m.listing_detail_summary_ranges({ count: ranges }),
    exact > 0 && m.listing_detail_summary_exact({ count: exact }),
    choices > 0 && m.listing_detail_summary_choices({ count: choices }),
    payments > 0 && m.listing_detail_summary_payments({ count: payments }),
  ]
    .filter((part) => part !== false)
    .join(" · ");
}

/**
 * The one artist a range row narrows to, whose colour and logo its tile
 * shows: every range names that artist alone. Null when a range takes any
 * artist or several, or two ranges name different ones.
 */
export function rangeArtist(ranges: readonly RangeFilter[]): ValidArtist | null {
  const [only, ...others] = rangesColumn(ranges, (filter) => filter.artist);
  return only === undefined || others.length > 0 ? null : (toUiArtist(only) ?? null);
}

/**
 * The one member a range row narrows to, whose picture and colour its card
 * shows: every range names that member alone. Null otherwise.
 */
export function rangeMember(ranges: readonly RangeFilter[]): string | null {
  const [only, ...others] = rangesColumn(ranges, (filter) => filter.member);
  return only === undefined || others.length > 0 ? null : only;
}

/**
 * How the composer shows an offered objekt or a collection an exact or "any
 * of" row names. It sits beside the form's values, which carry only token
 * ids and slugs.
 */
export type ComposerShown = {
  name: string;
  serial: number | null;
  /** undefined for a collection, or a copy nobody looked up */
  isReprint?: boolean;
  collection: Objekt.Collection | null;
};

export type ComposerDisplay = {
  tokens: ReadonlyMap<number, ComposerShown>;
  collections: ReadonlyMap<string, ComposerShown>;
};

export const emptyComposerDisplay: ComposerDisplay = {
  tokens: new Map(),
  collections: new Map(),
};

/**
 * What the composer needs to show a listing's current terms, every
 * option's collections included.
 */
export function listingComposerDisplay(listing: TradeListing): ComposerDisplay {
  return {
    tokens: new Map(
      listing.items.map((item) => [
        item.tokenId,
        {
          name: objektName(item.collection, item.attributes),
          serial: item.serial,
          isReprint: item.isReprint,
          collection: item.collection,
        },
      ]),
    ),
    collections: new Map(
      listing.options
        .flatMap((option) => option.wants)
        .flatMap((want): [string, ComposerShown][] => {
          switch (want.kind) {
            case "exact":
              return [
                [
                  want.objekt.slug,
                  {
                    name: objektName(want.collection, want.objekt),
                    serial: null,
                    collection: want.collection,
                  },
                ],
              ];
            case "choice":
              return want.options.map((option) => [
                option.slug,
                {
                  name: objektName(option.collection, option),
                  serial: null,
                  collection: option.collection,
                },
              ]);
            case "range":
              return [];
          }
        }),
    ),
  };
}

/**
 * What the composer needs to show a draft's terms.
 */
export function draftComposerDisplay(draft: ListingDraft): ComposerDisplay {
  return {
    tokens: new Map(
      draft.tokens.map(({ tokenId, serial, collection }) => [
        tokenId,
        { ...collectionShown(collection), serial },
      ]),
    ),
    collections: new Map(
      draft.collections.map((collection) => [collection.slug, collectionShown(collection)]),
    ),
  };
}

/**
 * A collection as the composer names it.
 */
export function collectionShown(collection: Objekt.Collection): ComposerShown {
  return {
    name: `${collection.season} ${collection.member} ${collection.collectionNo}`,
    serial: null,
    collection,
  };
}

/**
 * Why an objekt can't be offered, as a card's label names it.
 */
export function refusalLabel(reason: TokenRefusalReason) {
  switch (reason) {
    case "not_owned":
      return m.listing_composer_pill_not_owned();
    case "untransferable":
      return m.listing_composer_pill_untransferable();
    case "locked":
      return m.common_locked();
    case "live":
      return m.listing_composer_pill_live();
  }
}

/**
 * Why a listing's objekt can't be picked, as its card names it, or null
 * when it's free.
 */
export function availabilityLabel(availability: PoolAvailability) {
  switch (availability.kind) {
    case "free":
      return null;
    case "in_trade":
      return m.listing_composer_pill_live();
    case "traded":
      return m.listing_detail_pill_traded();
    case "blocked":
      switch (availability.reason) {
        case "moved":
          return m.listing_detail_pill_moved();
        case "untransferable":
          return m.listing_composer_pill_untransferable();
        case "locked":
          return m.common_locked();
      }
  }
}

/**
 * How many objekts one trade from the listing swaps on each side: its unit
 * size for the want rows' total, "1 : 5", or a buy listing's payment for
 * them, "$3.00 : 1". Null for a bundle (hasRatio(), against the `posted`
 * objekts it has ever offered), whose one trade takes everything.
 */
export function listingRatio(
  listing: {
    units: ListingUnits;
    wants: readonly ListingFeedWant[];
    payment: ListingPayment | null;
  },
  posted: number,
): TradeRatio | null {
  const { units } = listing;
  if (units.kind === "pool" && !hasRatio(units.unitSize, posted)) return null;
  return {
    give: units.kind === "pool" ? units.unitSize : 0,
    get: totalWanted(listing.wants),
    payment: listing.payment && {
      sender: listing.payment.side,
      amount: listing.payment.amount,
      currency: listing.payment.currency,
    },
  };
}

/**
 * The ratio a listing's pill shows (listingRatio()): only for one option without a payment, since several options trade at several ratios and a payment's ratio doesn't fit the pill.
 */
export function pillRatio(
  listing: {
    units: ListingUnits;
    options: readonly {
      wants: readonly ListingFeedWant[];
      payment: ListingPayment | null;
    }[];
  },
  posted: number,
) {
  const [first, ...others] = listing.options;
  return first === undefined || others.length > 0 || first.payment !== null
    ? null
    : listingRatio({ units: listing.units, ...first }, posted);
}

/**
 * What a buy listing has left to buy: "Up to 3" until a trade holds some
 * of its units, then "2 of 3 left". Nothing once its live trades hold the
 * rest, since the listing page says why nobody can take it.
 */
export function buyingText(units: Extract<ListingSize, { kind: "buy" }>) {
  if (units.taken === 0) {
    return m.market_listings_buying_up_to({ count: units.maxUnits });
  }
  const left = units.maxUnits - units.taken;
  return left > 0 ? m.market_listings_buying_left({ left, max: units.maxUnits }) : undefined;
}

/**
 * Each side of a ratio as text, its payment added to the side that sends
 * it: "1", "$3.00" for a sale's payment alone, "1 + $3.00" beside objekts.
 */
export function ratioSides({ give, get, payment }: TradeRatio) {
  const side = (count: number, sender: TradeSide) => {
    if (payment === null || payment.sender !== sender) return String(count);
    const price =
      payment.amount === null
        ? m.listing_payment_offer()
        : formatAmount(payment.amount, payment.currency);
    return count === 0 ? price : withPayment(String(count), price);
  };
  return { give: side(give, "from"), get: side(get, "to") };
}

/**
 * Every type a listing's options make it (listingTypesOf()), from its
 * units' kind, its payment's side and each option's objekt want rows.
 */
export function listingTypesOfListing(listing: {
  options: readonly {
    wants: readonly unknown[];
    payment: ListingPayment | null;
  }[];
  units: ListingUnits;
}) {
  return listingTypesOf({
    units: listing.units.kind,
    paymentSide: listingPaymentTerms(listing.options)?.side ?? null,
    options: listing.options.map((option) => ({
      objektWants: option.wants.length,
    })),
  });
}

// what kind of listing it is, as its badges and the feed's Type filter name it
export const listingTypeLabels = {
  trade: m.market_listings_trade,
  sell: m.market_listings_sell,
  buy: m.market_listings_buy,
} satisfies Record<ListingType, () => string>;

// a ratio as one line, "1 for $3.00"
export function ratioText(ratio: TradeRatio) {
  return m.market_listings_ratio(ratioSides(ratio));
}

/**
 * Why an objekt in the viewer's own collection can't be offered or given,
 * as its card names it: the reason posting and accepting would give.
 */
export function offerBlock(
  token: Pick<Objekt.Token, "tokenId" | "transferable">,
  flags: TokenFlags,
) {
  const reason = heldTokenRefusal(token, flags);
  return reason === null ? null : refusalLabel(reason);
}

/**
 * Whether a listing ended the way its poster means one to, traded or
 * withdrawn, rather than broken, removed or timed out (closed with the one
 * trade it ever made).
 */
export function endedNormally(
  state: ClosedListingState,
): state is Extract<ClosedListingState, { status: "filled" | "withdrawn" }> {
  return state.status === "filled" || state.status === "withdrawn";
}

/**
 * Every value the ranges allow in one column, or none when a range leaves
 * the column open, since the ranges together then allow any value.
 */
function rangesColumn<TValue extends string>(
  ranges: readonly RangeFilter[],
  pick: (filter: RangeFilter) => readonly TValue[],
): TValue[] {
  return ranges.some((filter) => pick(filter).length === 0)
    ? []
    : [...new Set(ranges.flatMap(pick))];
}

/**
 * The values a want row's picker offers in its filter panel and artist
 * switch: every value of the row's ranges or collections, with a range
 * row's column open when any of its ranges leaves it open. What the picker
 * lists comes from wantMatches().
 */
export function wantScope(want: ListingFeedWant): PickerScope {
  if (want.kind === "range") {
    const values = <TValue extends string>(pick: (filter: RangeFilter) => readonly TValue[]) =>
      rangesColumn(want.ranges, pick);
    return {
      artist: values((filter) => filter.artist).flatMap((artist) => toUiArtist(artist) ?? []),
      member: values((filter) => filter.member),
      season: values((filter) => filter.season),
      class: values((filter) => filter.class),
      onOffline: values((filter) => filter.on_offline),
    };
  }
  if (want.kind === "choice") {
    const open = openChoices(want);
    const values = (pick: (option: ObjektAttributes) => string) => [...new Set(open.map(pick))];
    return {
      artist: values((option) => option.artist).flatMap((artist) => toUiArtist(artist) ?? []),
      member: values((option) => option.member),
      season: values((option) => option.season),
      class: values((option) => option.class),
      onOffline: validOnlineTypes.filter((type) =>
        open.some((option) => option.onOffline === type),
      ),
    };
  }
  const { objekt } = want;
  const artist = toUiArtist(objekt.artist);
  return {
    artist: artist === undefined ? [] : [artist],
    member: [objekt.member],
    season: [objekt.season],
    class: [objekt.class],
    onOffline: validOnlineTypes.filter((type) => type === objekt.onOffline),
  };
}

/**
 * What a want row takes, as fitsWant() matches it: a range row's ranges, or
 * an exact or "any of" row's collections by slug, together for each version,
 * but the ones its trades gave already.
 */
export function wantMatches(want: ListingFeedWant): WantMatch[] {
  switch (want.kind) {
    case "range":
      return [{ ranges: want.ranges, slugs: [], version: want.version }];
    case "choice":
      return [...Map.groupBy(openChoices(want), (option) => option.version)].map(
        ([version, options]) => ({
          ranges: [],
          slugs: options.map((option) => option.slug),
          version,
        }),
      );
    case "exact":
      return [{ ranges: [], slugs: [want.objekt.slug], version: want.version }];
  }
}

/**
 * An objekt from the viewer's collection as a pick for a want row, with the
 * indexer values the picks are checked against.
 */
export function listingPick({ collection, objekt: token }: Objekt.Objekt): ListingPick {
  return {
    tokenId: token.tokenId,
    serial: token.serial,
    isReprint: token.isReprint ?? false,
    attributes: {
      slug: collection.slug,
      artist: collection.artist,
      member: collection.member,
      members: collection.members,
      collectionNo: collection.collectionNo,
      season: collection.season,
      class: collection.class,
      onOffline: collection.onOffline,
    },
    collection,
  };
}

// a pick as a card shows it, with its token id
export function pickShown(pick: ListingPick): ComposerShown & { tokenId: number } {
  return {
    tokenId: pick.tokenId,
    name: objektName(pick.collection, pick.attributes),
    serial: pick.serial,
    isReprint: pick.isReprint,
    collection: pick.collection,
  };
}

/**
 * What the card of an objekt on the poster's own listing says, or null
 * when it's free: a live trade or one that took it, that it left their
 * account, or why they can't give it now.
 */
export function standingLabel(standing: PoolStanding) {
  switch (standing.kind) {
    case "free":
      return null;
    case "in_trade":
      return m.listing_composer_pill_live();
    case "sent":
      return m.listing_poster_pill_sent();
    case "traded":
      return m.listing_detail_pill_traded();
    case "gone":
      return m.listing_detail_pill_gone();
    case "blocked":
      return availabilityLabel(standing);
  }
}

/**
 * The line under that card's name: "Available", who the live trade holding
 * it is with, who it was sent or traded to, or that it left the poster's
 * account.
 */
export function standingNote(standing: PoolStanding) {
  switch (standing.kind) {
    case "free":
      return m.listing_poster_note_available();
    case "in_trade":
      return standing.claimer === null
        ? m.listing_poster_note_other_trade()
        : m.listing_poster_note_with({ name: partyName(standing.claimer) });
    case "sent":
      return m.listing_poster_note_sent_to({
        name: partyName(standing.claimer),
      });
    case "traded":
      return m.listing_poster_note_traded_to({
        name: partyName(standing.claimer),
      });
    case "gone":
      return m.listing_poster_note_gone();
    case "blocked":
      return m.listing_poster_note_blocked();
  }
}

/**
 * How a listing's objekts stand, as the heading over them sums them up:
 * "3 available · 2 in trades · 1 sent · 2 traded · 1 gone", leaving out
 * what none are. The poster reads their standings (PoolStanding), anyone
 * else the pool's availability, whose kinds are among them.
 */
export function standingsSummary(standings: readonly { kind: PoolStanding["kind"] }[]) {
  const parts = [
    { kind: "free", message: m.market_listings_available },
    { kind: "in_trade", message: m.listing_poster_pool_in_trades },
    { kind: "sent", message: m.listing_poster_pool_sent },
    { kind: "traded", message: m.listing_poster_pool_traded },
    { kind: "gone", message: m.listing_poster_pool_gone },
    { kind: "blocked", message: m.listing_poster_pool_blocked },
  ] satisfies {
    kind: PoolStanding["kind"];
    message: (inputs: { count: number }) => string;
  }[];
  return parts
    .flatMap(({ kind, message }) => {
      const count = standings.filter((standing) => standing.kind === kind).length;
      return count > 0 ? [message({ count })] : [];
    })
    .join(" · ");
}
