import type { ObjektVersion } from "@apollo/cosmo/reprints";
import { validOnlineTypes } from "@apollo/cosmo/types/common";
import {
  type ListingOfferMode,
  liveTradeStatuses,
  type PaymentMethod,
  type TradeItemKind,
  type TradeOfferStatus,
  type TradeSide,
  type TradeWantKind,
} from "@apollo/database/web/types";
import {
  type InventoryObjekt,
  listingOfferRefusal,
  type OfferedToken,
  offerUnits,
  optionUnitsLeft,
  stillNeeded,
  type TradeWant,
  unitsLeft,
  type WantedCopy,
} from "@apollo/trades/allocate";
import {
  firstRefusal,
  type TokenFlags,
  type TokenOwnership,
  type TokenRefusal,
  tokenRefusal,
  type TokenRefusalReason,
} from "@apollo/trades/holdings";
import {
  type ListingAcceptance,
  listingAcceptance,
  listingParts,
  type ListingUnits,
  listingUnits,
  type NextStep,
  type TradeParts,
} from "@apollo/trades/lifecycle";
import { versionSchema } from "@apollo/trades/listing";
import {
  fromNumeric,
  type ListingPayment,
  parsePaymentItem,
  type TradePayment,
} from "@apollo/trades/payment";
import type { ObjektAttributes, RangeFilter } from "@apollo/trades/range";
import * as z from "zod";
import type { PublicUser } from "./auth";
import type { AuthErrorCode } from "./errors/auth";
import { ExpectedError } from "./errors/expected";
import type {
  ClaimTokenRefusal,
  ListingPickRefusal,
  OfferPartnerTokenRefusal,
  TradeErrorCode,
} from "./errors/trades";
import type { FeedbackRep } from "./feedback";
import type { Objekt } from "./objekt-conversion";
import type { ListingFeedCursor } from "./schema/listing-feed";
import type { CounterParent, TradeDispute, TradeParty } from "./trades";

export type { TokenRefusal, TokenRefusalReason } from "@apollo/trades/holdings";

/**
 * A posting or edit is refused over one offered token (TokenRefusal) by
 * returning it rather than throwing, so the composer can name the objekt
 * and serial.
 */
export type ListingWriteResult = { kind: "saved"; listingId: string } | TokenRefusal;

// the collection values an exact row, a choice row's option and an objekt item copy
const collectionValues = {
  slug: z.string(),
  artist: z.string(),
  member: z.string(),
  members: z.array(z.string()).min(1),
  collectionNo: z.string(),
  season: z.string(),
  class: z.string(),
  onOffline: z.string(),
};

/**
 * One range of a range row as stored, in the shape matching reads.
 */
const storedRangeSchema = z
  .object({
    artists: z.array(z.string()),
    members: z.array(z.string()),
    seasons: z.array(z.string()),
    classes: z.array(z.string()),
    onOfflines: z.array(z.enum(validOnlineTypes)),
    collectionNos: z.array(z.string()),
  })
  .transform(
    (range) =>
      ({
        artist: range.artists,
        member: range.members,
        collectionNo: range.collectionNos,
        season: range.seasons,
        class: range.classes,
        on_offline: range.onOfflines,
      }) satisfies RangeFilter,
  );

/**
 * How far a want row of a listing that closes once it has everything it asks for has got: the
 * objekts it takes in all (`needed`), how many completed trades gave (`received`), and how many
 * those and the live trades hold together (`taken`).
 */
export type WantGoal = { needed: number; received: number; taken: number };

// a want row's id and the columns its goal is read from
const wantProgress = {
  id: z.int(),
  needed: z.int().nullable(),
  received: z.int(),
  taken: z.int(),
};

/**
 * How a choice row's collection was given, on a row that takes each once: `received` in a completed
 * trade, `in_trade` by a live one, or null while the row still takes it.
 */
const choiceGivenSchema = z.enum(["received", "in_trade"]).nullable();
export type ChoiceGiven = z.infer<typeof choiceGivenSchema>;

/**
 * A want row as stored, parsed into its kind's shape, with a choice row's
 * collections (`options`, in slug order) and a range row's ranges
 * (`ranges`, in position order) read alongside it, and its `goal`
 * (WantGoal), null while the listing takes the row for as long as its pool
 * lasts. The table's CHECK keeps every kind's columns filled and the input
 * schemas give every range row a range, so a parse failure means the schema
 * and this parser have drifted apart.
 */
export const storedWantSchema = z
  .discriminatedUnion("kind", [
    z
      .object({
        kind: z.literal("exact"),
        count: z.int(),
        version: versionSchema,
        ...wantProgress,
        ...collectionValues,
      })
      .transform(({ kind, count, version, id, needed, received, taken, ...objekt }) => ({
        kind,
        count,
        version,
        id,
        needed,
        received,
        taken,
        objekt,
      })),
    z.object({
      kind: z.literal("range"),
      count: z.int(),
      version: versionSchema,
      ...wantProgress,
      ranges: z.array(storedRangeSchema).min(1),
    }),
    z.object({
      kind: z.literal("choice"),
      count: z.int(),
      ...wantProgress,
      options: z.array(
        z.object({ ...collectionValues, version: versionSchema, given: choiceGivenSchema }),
      ),
    }),
    // no amount when the listing only takes offers on its payment
    z.object({
      kind: z.literal("payment"),
      amount: z.string().transform(fromNumeric).nullable(),
      currency: z.string(),
    }),
  ])
  .transform((row) => {
    if (row.kind === "payment") return row;
    const { needed, received, taken, ...want } = row;
    const goal: WantGoal | null = needed === null ? null : { needed, received, taken };
    return { ...want, goal };
  });

export type StoredWant = z.output<typeof storedWantSchema>;

// a want row objekts fill
type ObjektWant = Exclude<StoredWant, { kind: "payment" }>;

/**
 * One option of a listing: the objekt rows the claimer fills when they give
 * it, and the listing's payment as it prices this option, null when the
 * option asks for none. The poster's payment on top prices every option
 * alike.
 */
export type ListingOption<TWant = ObjektWant> = {
  wants: TWant[];
  payment: ListingPayment | null;
};

/**
 * A listing's payment priced by one payment want row, from the side,
 * methods and offer mode on the listing row. Throws when they disagree,
 * which the post and edit paths never write: an asking price on a listing
 * that only takes offers or none on another.
 */
function pricedPayment(
  listing: {
    id: string;
    paymentSide: TradeSide;
    paymentMethods: PaymentMethod[];
    offers: ListingOfferMode;
  },
  row: Extract<StoredWant, { kind: "payment" }>,
): ListingPayment {
  const terms = {
    side: listing.paymentSide,
    currency: row.currency,
    methods: listing.paymentMethods,
  };
  if (listing.offers === "offer_only" && row.amount === null) {
    return { ...terms, mode: listing.offers, amount: null };
  }
  if (listing.offers !== "offer_only" && row.amount !== null) {
    return { ...terms, mode: listing.offers, amount: row.amount };
  }
  throw new Error(`listing ${listing.id} has a price its offer mode refuses`);
}

/**
 * A listing's options (ListingOption) in order, from its stored want rows
 * grouped by `option` and the side, methods and offer mode on the listing
 * row. The claimer's payment rows price the options they sit in, and the
 * poster's one row prices every option. Throws on what the post and edit
 * paths never write: a gap in the options, half a payment, or a payment
 * row on the wrong side.
 */
export function listingOptions(
  listing: {
    id: string;
    paymentSide: TradeSide | null;
    paymentMethods: PaymentMethod[];
    offers: ListingOfferMode | null;
  },
  rows: readonly { option: number }[],
): ListingOption[] {
  const grouped = Map.groupBy(rows, (row) => row.option);
  const options = Array.from({ length: grouped.size }, (_, option) => {
    const stored = grouped.get(option);
    if (stored === undefined) {
      throw new Error(`listing ${listing.id} has no option ${option}`);
    }
    const wants = stored.map((want) => storedWantSchema.parse(want));
    return {
      wants: wants.flatMap((want) => (want.kind === "payment" ? [] : [want])),
      row: wants.find((want) => want.kind === "payment"),
    };
  });
  const { paymentSide, offers } = listing;
  const paid = options.flatMap(({ row }) => row ?? []);
  if (paymentSide === null || offers === null) {
    if (paid.length > 0 || (paymentSide === null) !== (offers === null)) {
      throw new Error(`listing ${listing.id} has half a payment`);
    }
    return options.map(({ wants }) => ({ wants, payment: null }));
  }
  const terms = { ...listing, paymentSide, offers };
  if (paymentSide === "from") {
    const [row] = paid;
    if (row === undefined || paid.length > 1 || options[0]?.row !== row) {
      throw new Error(`listing ${listing.id} has half a payment`);
    }
    const payment = pricedPayment(terms, row);
    return options.map(({ wants }) => ({ wants, payment }));
  }
  if (paid.length === 0) {
    throw new Error(`listing ${listing.id} has half a payment`);
  }
  return options.map(({ wants, row }) => ({
    wants,
    payment: row === undefined ? null : pricedPayment(terms, row),
  }));
}

/**
 * The listing's payment terms every option shares (who sends it, its
 * currency, methods and offer mode), from whichever option carries it, or
 * null without a payment.
 */
export function listingPaymentTerms(options: readonly Pick<ListingOption<unknown>, "payment">[]) {
  return options.find((option) => option.payment !== null)?.payment ?? null;
}

/**
 * How one of a listing's options takes claims and offers
 * (listingAcceptance()), from its want rows and, when it asks for the
 * payment, the payment's offer mode.
 */
export function acceptanceOf(option: {
  wants: readonly { kind: TradeWantKind }[];
  payment: Pick<ListingPayment, "mode"> | null;
}): ListingAcceptance {
  return listingAcceptance(option.wants, option.payment?.mode ?? null);
}

/**
 * Whether any of a listing's options takes offers, which the poster's
 * Offers tab follows.
 */
export function takesOffers(options: readonly Parameters<typeof acceptanceOf>[0][]) {
  return options.some((option) => acceptanceOf(option) !== "claim");
}

/**
 * How many collections a range row covers: `total` counts each collection
 * once however many of its ranges match it, and `perRange` holds each
 * range's own count, in the row's order.
 */
export type RangeCounts = { total: number; perRange: number[] };

/**
 * A range row's counts (RangeCounts), of every collection and of only the
 * ones with a Reprint Series version.
 */
export type RangeMatchCounts = RangeCounts & { reprinted: RangeCounts };

/**
 * The counts for the version the row takes: nearly every collection has
 * originals, but only some have reprints.
 */
export function rangeCounts(
  counts: RangeMatchCounts,
  version: ObjektVersion | null | undefined,
): RangeCounts {
  return version === "reprint" ? counts.reprinted : counts;
}

/**
 * What a want row's goal leaves for more trades to give (WantLeft), as a property to spread, and
 * none on a row without a goal.
 */
function wantLeft(want: ObjektWant): Pick<TradeWant, "left"> {
  return want.goal === null
    ? {}
    : {
        left: {
          count: Math.max(want.goal.needed - want.goal.taken, 0),
          given:
            want.kind === "choice"
              ? want.options.flatMap(({ slug, given }) => (given === null ? [] : [slug]))
              : [],
        },
      };
}

/**
 * What a want row takes in each trade, as allocation reads it, whether the row is stored or an edit
 * is about to store it.
 */
export function wantTerms(
  want:
    | { kind: "exact"; count: number; version: ObjektVersion | null; objekt: { slug: string } }
    | {
        kind: "range";
        count: number;
        version: ObjektVersion | null;
        ranges: readonly RangeFilter[];
      }
    | {
        kind: "choice";
        count: number;
        options: readonly { slug: string; version: ObjektVersion | null }[];
      },
): TradeWant {
  const { count } = want;
  switch (want.kind) {
    case "exact":
      return { kind: "exact", slug: want.objekt.slug, count, version: want.version };
    case "range":
      return { kind: "range", ranges: want.ranges, count, version: want.version };
    case "choice":
      return {
        kind: "choice",
        options: want.options.map(({ slug, version }) => ({ slug, version })),
        count,
      };
  }
}

/**
 * A stored want objekts fill, as allocation and the assignment check read
 * it, with what its goal leaves.
 */
export function toTradeWant(want: ObjektWant): TradeWant {
  return { ...wantTerms(want), ...wantLeft(want) };
}

/**
 * Whether the poster has all a want row asks for: it needs less than one more trade gives, as
 * wantMet() in @apollo/database/web/sql decides it for closing.
 */
export function wantMet({ count, goal }: Pick<ObjektWant, "count" | "goal">) {
  return goal !== null && goal.needed - goal.received < count;
}

/**
 * How many objekts a listing's completed trades gave toward what it needs. A completion leaves the
 * listing's `updated_at` alone, so an edit is held to this total too.
 */
export function receivedTotal(options: readonly { wants: readonly Pick<ObjektWant, "goal">[] }[]) {
  return options
    .flatMap(({ wants }) => wants)
    .reduce((total, { goal }) => total + (goal?.received ?? 0), 0);
}

/**
 * The collections an "any of" row still takes: all of them, but the ones its trades gave already on
 * a row that takes each once.
 */
export function openChoices<TChoice extends { given: ChoiceGiven }>(want: {
  options: readonly TChoice[];
}) {
  return want.options.filter(({ given }) => given === null);
}

/**
 * How many objekts a feed row says a want asks for: what the poster still needs on a listing that
 * closes once it has everything, or all of it once they have it, else what each trade gives.
 */
export function wantedCount({ count, goal }: Pick<ObjektWant, "count" | "goal">) {
  if (goal === null) return count;
  return wantMet({ count, goal }) ? goal.needed : goal.needed - goal.received;
}

/**
 * What a listing still asks for: its options, their "any of" rows without the collections received.
 */
export function stillWanted<TWant extends ObjektWant>(
  options: readonly ListingOption<TWant>[],
): ListingOption<TWant>[] {
  return options.map((option) => ({
    ...option,
    wants: option.wants.map((want) =>
      want.kind === "choice"
        ? {
            ...want,
            options: want.options.filter(({ given }) => given !== "received"),
          }
        : want,
    ),
  }));
}

/**
 * An option as allocation, the assignment check and the offer checks read
 * it: its objekt rows as trade wants, and its payment.
 */
export function tradeOption(option: ListingOption): ListingOption<TradeWant> {
  return { wants: option.wants.map(toTradeWant), payment: option.payment };
}

/**
 * An objekt item as stored, with the collection values it copied.
 */
export const storedObjektItemSchema = z
  .object({ tokenId: z.int(), ...collectionValues })
  .transform(({ tokenId, ...attributes }) => ({ tokenId, attributes }));

/**
 * A trade's payment, every unit's together, and the side that sends it, or
 * null without one.
 */
export function tradePayment(
  items: readonly ({ kind: TradeItemKind } & Parameters<typeof parsePaymentItem>[0])[],
): TradePayment | null {
  const item = items.find((each) => each.kind === "payment");
  if (item === undefined) return null;
  const { sender, amount, currency } = parsePaymentItem(item);
  return { sender, amount, currency };
}

/**
 * An offered objekt in the feed. The serial comes from the indexer and the
 * collection from the slug the listing copied, so a token the indexer has
 * lost still shows its collection, or its copied values without one.
 */
export type ListingFeedItem = {
  tokenId: number;
  serial: number | null;
  isReprint: boolean;
  attributes: ObjektAttributes;
  collection: Objekt.Collection | null;
};

/**
 * A want row in the feed, in posted order. Exact rows, and each collection
 * of a choice row, carry their collection for the thumbnail and number.
 */
export type ListingFeedWant =
  | (Extract<StoredWant, { kind: "exact" }> & {
      collection: Objekt.Collection | null;
    })
  | (Omit<Extract<StoredWant, { kind: "choice" }>, "options"> & {
      options: (ObjektAttributes & {
        version: ObjektVersion | null;
        given: ChoiceGiven;
        collection: Objekt.Collection | null;
      })[];
    })
  | Extract<StoredWant, { kind: "range" }>;

/**
 * A listing's units as its reads show them (ListingUnits): a pool listing's
 * unit size, or a buy listing's most units with how many its live and
 * completed trades hold (`taken`), which may reach `maxUnits` while live
 * trades hold the rest.
 */
export type ListingSize =
  | Extract<ListingUnits, { kind: "pool" }>
  | (Extract<ListingUnits, { kind: "buy" }> & { taken: number });

/**
 * A listing's units as its reads show them (ListingSize), from its row and
 * the units its live and completed trades hold (`taken`).
 */
export function listingSize(
  row: Parameters<typeof listingUnits>[0] & { taken: number },
): ListingSize {
  const units = listingUnits(row);
  return units.kind === "buy" ? { ...units, taken: row.taken } : units;
}

/**
 * An open listing as a feed slip shows it. `items` is its pool, empty on a
 * buy listing, `units` how many of them one trade takes for the want rows
 * and payment at their counts or how many units a buy listing pays for
 * (ListingSize), `options` what the claimer can give, one of them, and
 * `posted` how many objekts it has ever offered (the pool and the ones that
 * left it).
 */
export type ListingSlip = {
  id: string;
  bumpedAt: Date;
  items: ListingFeedItem[];
  options: ListingOption<ListingFeedWant>[];
  units: ListingSize;
  posted: number;
};

/**
 * An open listing in the feed, with its poster and their rating, null
 * without a visible rating or a poster.
 */
export type ListingFeedRow = ListingSlip & {
  poster: PublicUser | null;
  cosmoUsername: string | null;
  rep: FeedbackRep | null;
};

/**
 * One of the viewer's own open listings on My trades, with what waits on
 * it: the pending offers to answer and the trades under way.
 */
export type MyListingRow = ListingSlip & {
  // the username of the viewer's account the listing posts from, null when it has none
  account: string | null;
  offers: number;
  liveTrades: number;
};

/**
 * Whether a listing reads as a ratio rather than a bundle: one trade takes
 * fewer objekts than it has ever offered (`posted`, the pool and the ones
 * that left it). A ratio listing whose pool is down to one trade's worth
 * still reads as its ratio, and a listing of one objekt never does.
 */
export function hasRatio(unitSize: number, posted: number) {
  return unitSize < posted;
}

export type ListingFeedPage = {
  rows: ListingFeedRow[];
  nextCursor: ListingFeedCursor | undefined;
};

export type MyListingsPage = {
  rows: MyListingRow[];
  nextCursor: ListingFeedCursor | undefined;
};

/**
 * Where a listing stands, parsed from the listing row and its trades. A
 * filled listing names the COSMO account its latest completed trade went
 * to and how many of its trades completed. Listings never expire, so there
 * is no expired state, and no claim takes a whole listing: nothing writes
 * `timed_out`, which only listings that closed when their one trade timed
 * out hold.
 */
export const listingStateSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("open") }),
  z.object({
    status: z.literal("filled"),
    endedAt: z.date(),
    counterparty: z.string().nullable(),
    trades: z.int(),
  }),
  z.object({
    status: z.enum(["withdrawn", "broken", "removed", "timed_out"]),
    endedAt: z.date(),
  }),
]);

export type ListingState = z.output<typeof listingStateSchema>;
export type ClosedListingState = Exclude<ListingState, { status: "open" }>;

/**
 * Why a pool objekt the poster can't give right now is held back: it left
 * their account (or the indexer lost it), COSMO won't transfer it, or they
 * locked it.
 */
export type PoolBlockReason = "moved" | "untransferable" | "locked";

/**
 * Where one of a listing's offered objekts stands:
 * - `free`: the poster can give it, so a claim can pick it;
 * - `in_trade`: a live trade holds it;
 * - `traded`: it left the pool `at` then, given in a trade or gone from the
 *   poster, and stays on the listing as its history;
 * - `blocked`: still in the pool, but the poster can't give it now.
 */
export type PoolAvailability =
  | { kind: "free" }
  | { kind: "in_trade" }
  | { kind: "traded"; at: Date }
  | { kind: "blocked"; reason: PoolBlockReason };

/**
 * A token as the indexer has it, which judging a pool objekt or an offer
 * reads: missing when the indexer doesn't know the id.
 */
type IndexedToken =
  | Extract<TokenOwnership, { kind: "missing" }>
  | (Extract<TokenOwnership, { kind: "found" }> & {
      attributes: ObjektAttributes;
      version: ObjektVersion | null;
    });

/**
 * Where a listing's objekt stands (PoolAvailability): a row with `leftAt`
 * has left the pool; a live one is in a trade whoever holds it now, since
 * the poster sending it in that trade moves it before the drain drops it;
 * the rest are free unless the poster can't give them (tokenRefusal).
 */
export function poolAvailability(
  item: { tokenId: number; leftAt: Date | null },
  state: IndexedToken | undefined,
  fromAddress: string,
  flags: TokenFlags,
): PoolAvailability {
  if (item.leftAt !== null) return { kind: "traded", at: item.leftAt };
  const reason = flags.live.has(item.tokenId)
    ? "live"
    : tokenRefusal(state ?? { kind: "missing", tokenId: item.tokenId }, fromAddress, flags);
  switch (reason) {
    case null:
      return { kind: "free" };
    case "live":
      return { kind: "in_trade" };
    case "not_owned":
      return { kind: "blocked", reason: "moved" };
    case "untransferable":
    case "locked":
      return { kind: "blocked", reason };
  }
}

/**
 * An offered objekt on the listing page, with where it stands.
 */
export type ListingItem = ListingFeedItem & { availability: PoolAvailability };

/**
 * What stops every claim on an open listing right now:
 * - `blocked`: a fault on the poster's side. Their account or terms refuse
 *   any claim (posterBlocked()), or fewer than a trade's worth of the pool
 *   is free or in a trade, the rest locked, moved or untransferable.
 * - `busy`: nothing is wrong, but trades hold so much of the pool, of a
 *   buy listing's units, or of what the poster still needs, that no
 *   trade's worth is free until one of them ends.
 */
export type ListingStop = "blocked" | "busy";

/**
 * What stops every claim on an open listing (ListingStop), or null when a
 * trade's worth of it is free, no option is all in trades (optionTaken()),
 * and the poster's side allows a claim. A buy listing has no pool, so only
 * its units held by trades stop a claim.
 */
export function listingStop(
  pool: readonly { availability: PoolAvailability }[],
  units: ListingSize,
  options: readonly { wants: readonly ObjektWant[] }[],
  posterRefused: boolean,
): ListingStop | null {
  if (posterRefused) return "blocked";
  if (units.kind === "buy") {
    return units.taken >= units.maxUnits ? "busy" : null;
  }
  const count = (kinds: readonly PoolAvailability["kind"][]) =>
    pool.filter(({ availability }) => kinds.includes(availability.kind)).length;
  if (count(["free", "in_trade"]) < units.unitSize) return "blocked";
  return count(["free"]) < units.unitSize || optionTaken(options) ? "busy" : null;
}

/**
 * Whether completed and live trades bring all of one of the options, so the listing takes no more:
 * it closes once the poster has it, and opens up again if one of the live ones falls through.
 */
function optionTaken(options: readonly { wants: readonly ObjektWant[] }[]) {
  return options.some(({ wants }) => optionUnitsLeft(wants.map(toTradeWant)) === 0);
}

/**
 * What trades hold all of on a `busy` listing (listingStop()): its free pool, a buy listing's
 * units, or all of one of its options. `complete` when the poster already has all of an option, so
 * the listing closes with its last live trade and never opens up again.
 */
export type BusyHold = "pool" | "units" | "wants" | "complete";

export function busyHold({
  units,
  options,
}: {
  units: ListingSize;
  options: readonly { wants: readonly ObjektWant[] }[];
}): BusyHold {
  if (units.kind === "buy") return "units";
  if (options.some(({ wants }) => wants.some(wantMet))) return "complete";
  return optionTaken(options) ? "wants" : "pool";
}

/**
 * A listing's public detail. The poster is null once their account is
 * deleted. `items` are every objekt it has offered in posted order, the
 * pool's and the ones that left it, and one trade takes a unit (`units`)
 * of the pool's, or of a buy listing's units, for one of its `options`,
 * each with its want rows at their counts and what one unit's payment is
 * and who sends it. `stop` says what stops
 * every claim on an open listing right now (ListingStop), null when
 * nothing does. `rep` is the listing address's rating, null without a
 * visible rating or a poster.
 */
export type TradeListing<TPoster = PublicUser> = {
  id: string;
  createdAt: Date;
  updatedAt: Date;
  // its place in the feed: when it was posted or last bumped
  bumpedAt: Date;
  note: string | null;
  poster: TPoster | null;
  cosmoUsername: string | null;
  rep: FeedbackRep | null;
  units: ListingSize;
  items: ListingItem[];
  options: ListingOption<ListingFeedWant>[];
  state: ListingState;
  stop: ListingStop | null;
};

/**
 * A listing read for one of its options, the one a viewer gives: the
 * option's index, want rows and payment beside everything the options
 * share.
 */
export type ListingAt = Omit<TradeListing, "options"> &
  ListingOption<ListingFeedWant> & { option: number };

/**
 * The listing at its option `option` (ListingAt). Throws on an option it
 * doesn't have, which only a caller holding an older read could ask for.
 */
export function listingAt(listing: TradeListing, option: number): ListingAt {
  const { options, ...shared } = listing;
  const chosen = options[option];
  if (chosen === undefined) {
    throw new Error(`listing ${listing.id} has no option ${option}`);
  }
  return { ...shared, ...chosen, option };
}

/**
 * What each side does in the trade the listing at one option would start
 * (listingParts()).
 */
export function optionParts(listing: Pick<ListingAt, "units" | "wants" | "payment">) {
  return listingParts({
    units: listing.units.kind,
    paymentSide: listing.payment?.side ?? null,
    objektWants: listing.wants.length,
  });
}

/**
 * The listing's pool: the objekts it offers that haven't left it, in posted
 * order, whatever else they're doing.
 */
export function poolItems<TItem extends Pick<ListingItem, "availability">>(listing: {
  items: readonly TItem[];
}) {
  return listing.items.filter((item) => item.availability.kind !== "traded");
}

/**
 * Some of what a want row takes, as fitsWant() matches it: objekts of any
 * collection its `ranges` cover or its `slugs` name, in one version, null for
 * either. An "any of" row has one for each version its collections ask for.
 */
export type WantMatch = { ranges: RangeFilter[]; slugs: string[]; version: ObjektVersion | null };

/**
 * A copy the viewer picked to give, with the collection values the picks
 * are checked against each want row and the collection its card shows.
 */
export type ListingPick = {
  tokenId: number;
  serial: number;
  isReprint: boolean;
  attributes: ObjektAttributes;
  collection: Objekt.Collection;
};

/**
 * A pick as a want row judges it (fitsWant()). A row that takes one version
 * lists only copies known to be it, so a copy nobody has judged yet reads as
 * an original here only on a row that takes either.
 */
export function pickedCopy({ attributes, isReprint }: ListingPick): WantedCopy {
  return { ...attributes, version: isReprint ? "reprint" : "original" };
}

/**
 * The viewer's side of one want row: how many usable copies of the
 * collections it fits they own and how many it is short once every row
 * draws on them, and which of an "any of" row's collections they have such
 * a copy of (`held`, by slug, empty for any other row).
 */
export type CandidateRow = {
  owned: number;
  missing: number;
  held: string[];
};

/**
 * The viewer's side of one of a listing's options: the most units they can
 * take giving it, 0 when they can't fill one, with how many matching
 * objekts they own and are short per want row.
 */
export type CandidateOption = {
  units: number;
  rows: CandidateRow[];
};

/**
 * How many objekts each side of a trade from a listing sends, the poster's
 * first, and its payment with the side that sends it: "2 for 3", "1 for
 * $3.00". A listing's own ratio counts one unit.
 */
export type TradeRatio = {
  give: number;
  get: number;
  // a listing's asking price, null when it only takes offers, or a trade's payment
  payment: {
    sender: TradeSide;
    amount: number | null;
    currency: string;
  } | null;
};

/**
 * Why the poster's own account stops them accepting: they no longer hold
 * the listing's address, while they hold another (`cosmo_not_held`) or none.
 */
export type PosterRefusal = Extract<AuthErrorCode, "cosmo_not_linked" | "cosmo_not_held">;

/**
 * Why the claimer's own account stops them accepting: they're banned, or no
 * longer hold the address the offer pinned, while they hold another
 * (`cosmo_not_held`) or none.
 */
export type ClaimerRefusal = Extract<
  AuthErrorCode,
  "forbidden" | "cosmo_not_linked" | "cosmo_not_held"
>;

/**
 * Why each side can't accept an offer on a listing right now, as the error accepting it would
 * refuse with, so the page can reuse its copy. Only the accepter's own objekt is named with why.
 * The poster hears about the claimer's account only as `offer_unavailable`, and the claimer about
 * the poster's only as `listing_unavailable`, as a claim does.
 */
type OfferRefusals = {
  from:
    | SharedOfferRefusal
    | { code: PosterRefusal }
    | { code: "offer_unavailable"; tokenId: number | null };
  to: SharedOfferRefusal | { code: "listing_unavailable" | ClaimerRefusal };
};

type SharedOfferRefusal =
  | {
      code: Extract<TradeErrorCode, "offer_expired" | "listing_updated" | "listing_full">;
    }
  | { code: "listing_pick_unavailable"; tokenId: number }
  | {
      code: "claim_token_unavailable";
      tokenId: number;
      reason: TokenRefusalReason;
    };

// a refusal for the side accepting, which it names, so a code never pairs with the wrong side
export type OfferRefusal<TSide extends TradeSide = TradeSide> = {
  [S in TSide]: OfferRefusals[S] & { accepter: S };
}[TSide];

/**
 * The check accepting an offer on a listing, or sending a claim or a counter
 * on one, fails, whoever acts, which offerRefusal() and failedCheckError()
 * turn into the acting side's refusal.
 */
export type FailedOfferCheck =
  | { check: "offer_expired" | "listing_updated" | "listing_full" }
  | { check: "poster"; refusal: PosterRefusal }
  | { check: "pick"; refusal: TokenRefusal }
  | { check: "claimer"; refusal: ClaimerRefusal }
  | { check: "claimer_token"; tokenId: number; reason: TokenRefusalReason };

// each side's refusal for a failed check, which offerRefusal() picks by the accepter
type OfferRefusalOf = {
  [S in TradeSide]: (failed: FailedOfferCheck) => OfferRefusal<S>;
};

const offerRefusalOf: OfferRefusalOf = {
  from: (failed) => {
    const accepter = "from";
    switch (failed.check) {
      case "offer_expired":
      case "listing_updated":
      case "listing_full":
        return { accepter, code: failed.check };
      case "poster":
        return { accepter, code: failed.refusal };
      case "pick":
        return failed.refusal.reason === "live"
          ? {
              accepter,
              code: "listing_pick_unavailable",
              tokenId: failed.refusal.tokenId,
            }
          : {
              accepter,
              code: "claim_token_unavailable",
              tokenId: failed.refusal.tokenId,
              reason: failed.refusal.reason,
            };
      case "claimer":
        return { accepter, code: "offer_unavailable", tokenId: null };
      case "claimer_token":
        return { accepter, code: "offer_unavailable", tokenId: failed.tokenId };
    }
  },
  to: (failed) => {
    const accepter = "to";
    switch (failed.check) {
      case "offer_expired":
      case "listing_updated":
      case "listing_full":
        return { accepter, code: failed.check };
      case "poster":
        return { accepter, code: "listing_unavailable" };
      case "pick":
        return {
          accepter,
          code: "listing_pick_unavailable",
          tokenId: failed.refusal.tokenId,
        };
      case "claimer":
        return { accepter, code: failed.refusal };
      case "claimer_token":
        return {
          accepter,
          code: "claim_token_unavailable",
          tokenId: failed.tokenId,
          reason: failed.reason,
        };
    }
  },
};

/**
 * The first check accepting the offer fails right now, or null when it would go through, in
 * `$acceptOffer`'s order (recheckListingOffer() in claim.server.ts), against the listing's option
 * the offer gives.
 */
function failedOfferCheck(
  offer: {
    expiresAt: Date;
    option: number;
    picks: readonly number[];
    units: number | null;
    given: readonly number[];
    payment: TradePayment | null;
  },
  listing: {
    fromAddress: string;
    pool: ReadonlySet<number>;
    units: ListingSize;
    options: readonly ListingOption<TradeWant>[];
    posterRefusal: PosterRefusal | null;
  },
  claimer: { address: string; refusal: ClaimerRefusal | null },
  tokens: {
    states: ReadonlyMap<number, IndexedToken>;
    poster: TokenFlags;
    claimer: TokenFlags;
  },
  now: Date,
): FailedOfferCheck | null {
  if (offer.expiresAt.getTime() <= now.getTime()) {
    return { check: "offer_expired" };
  }
  // an edit that dropped the option the offer gives, or the units it takes, changed its terms
  const option = listing.options[offer.option];
  const units = offerUnits(offer, listing.units);
  if (option === undefined || units === null) {
    return { check: "listing_updated" };
  }
  const given = offer.given.map((tokenId): OfferedToken => {
    const state = tokens.states.get(tokenId);
    return state?.kind === "found"
      ? { kind: "found", tokenId, ...state.attributes, version: state.version }
      : { kind: "missing", tokenId };
  });
  const misfit = listingOfferRefusal(
    {
      picks: offer.picks,
      units: offer.units,
      given,
      payment: offer.payment,
    },
    { ...listing, ...option },
  );
  if (misfit?.reason === "token_missing") {
    return {
      check: "claimer_token",
      tokenId: misfit.tokenId,
      reason: "not_owned",
    };
  }
  if (misfit) return { check: "listing_updated" };
  if (listing.posterRefusal !== null) {
    return { check: "poster", refusal: listing.posterRefusal };
  }
  if (
    (listing.units.kind === "buy" && units > unitsLeft(listing.units)) ||
    !stillNeeded(
      listing.options.map(({ wants }) => wants),
      offer.option,
      units,
      given.flatMap((token) => (token.kind === "found" ? [token] : [])),
    )
  ) {
    return { check: "listing_full" };
  }

  const pick = firstRefusal(
    offer.picks,
    { states: tokens.states, ...tokens.poster },
    listing.fromAddress,
  );
  if (pick) return { check: "pick", refusal: pick };

  if (claimer.refusal !== null) {
    return { check: "claimer", refusal: claimer.refusal };
  }
  const token = firstRefusal(
    offer.given,
    { states: tokens.states, ...tokens.claimer },
    claimer.address,
  );
  return token ? { check: "claimer_token", tokenId: token.tokenId, reason: token.reason } : null;
}

/**
 * Why `accepter` accepting the offer would be refused right now
 * (failedOfferCheck()), or null when it would go through: the poster gets
 * `$acceptOffer`'s codes and the claimer `$claimListing`'s (OfferRefusal).
 */
export function offerRefusal<TSide extends TradeSide>(
  accepter: TSide,
  ...judged: Parameters<typeof failedOfferCheck>
): OfferRefusal<TSide> | null {
  const failed = failedOfferCheck(...judged);
  return failed === null ? null : offerRefusalOf[accepter](failed);
}

/**
 * The error accepting throws for a refusal, carrying the token it names: the
 * accepter's own with why, the other party's without.
 */
export function offerRefusalError(refusal: OfferRefusal): ExpectedError {
  switch (refusal.code) {
    case "offer_expired":
    case "listing_updated":
    case "listing_full":
    case "listing_unavailable":
    case "cosmo_not_linked":
    case "cosmo_not_held":
    case "forbidden":
      return new ExpectedError(refusal.code);
    case "offer_unavailable":
      return refusal.tokenId === null
        ? new ExpectedError(refusal.code)
        : new ExpectedError(refusal.code, {
            tokenId: refusal.tokenId,
          } satisfies OfferPartnerTokenRefusal);
    case "listing_pick_unavailable":
      return new ExpectedError(refusal.code, {
        tokenId: refusal.tokenId,
      } satisfies ListingPickRefusal);
    case "claim_token_unavailable":
      return new ExpectedError(refusal.code, {
        tokenId: refusal.tokenId,
        reason: refusal.reason,
      } satisfies ClaimTokenRefusal);
  }
}

/**
 * The error a failed check throws at `side`, the party acting on a trade from
 * a listing (OfferRefusal), so a claim's and a counter's checks speak to
 * their sender in the words accepting would.
 */
export function failedCheckError(side: TradeSide, failed: FailedOfferCheck): ExpectedError {
  return offerRefusalError(offerRefusalOf[side](failed));
}

/**
 * The objekt an offer's refusal names, as the offer shows it, `claim_token_unavailable` naming the
 * accepter's own.
 * Null when the refusal names none or the indexer doesn't know the objekt's serial, so the copy
 * can't name it.
 */
export function refusedOfferToken(
  refusal: OfferRefusal,
  offer: {
    picks: readonly ListingFeedItem[];
    given: readonly ListingFeedItem[];
  },
): (ListingFeedItem & { serial: number }) | null {
  const find = (items: readonly ListingFeedItem[], tokenId: number | null) => {
    const item = items.find((shown) => shown.tokenId === tokenId);
    return item === undefined || item.serial === null ? null : { ...item, serial: item.serial };
  };
  switch (refusal.code) {
    case "offer_unavailable":
      return find(offer.given, refusal.tokenId);
    case "listing_pick_unavailable":
      return find(offer.picks, refusal.tokenId);
    case "claim_token_unavailable":
      return find(refusal.accepter === "from" ? offer.picks : offer.given, refusal.tokenId);
    default:
      return null;
  }
}

/**
 * What an offer on a listing or a counter to it gives: how many units it
 * takes, the poster's objekts it picks from the pool, the claimer's tokens
 * across every want row, and its payment per unit, null without one.
 */
export type OfferTerms = {
  units: number;
  picks: readonly number[];
  given: readonly number[];
  amount: number | null;
};

// the objekts a counter adds to one side, in its order, and those it drops, in the offer's
type TokenChange = { added: number[]; removed: number[] };

/**
 * What a counter changes against the offer it answers, each part null when
 * the counter keeps it: the poster's picks, the claimer's tokens, the
 * units, and the payment per unit.
 */
export type CounterDiff = {
  picks: TokenChange | null;
  given: TokenChange | null;
  units: { before: number; after: number } | null;
  amount: { before: number | null; after: number | null } | null;
};

/**
 * What the counter changes against the offer (CounterDiff), or null when it
 * changes nothing, which a counter may not. Neither the order of a side's
 * objekts nor which want row the claimer's fill counts as a change.
 */
export function counterDiff(offer: OfferTerms, counter: OfferTerms): CounterDiff | null {
  const tokenChange = (before: readonly number[], after: readonly number[]): TokenChange | null => {
    const added = after.filter((tokenId) => !before.includes(tokenId));
    const removed = before.filter((tokenId) => !after.includes(tokenId));
    return added.length === 0 && removed.length === 0 ? null : { added, removed };
  };
  const diff: CounterDiff = {
    picks: tokenChange(offer.picks, counter.picks),
    given: tokenChange(offer.given, counter.given),
    units: offer.units === counter.units ? null : { before: offer.units, after: counter.units },
    amount:
      offer.amount === counter.amount ? null : { before: offer.amount, after: counter.amount },
  };
  return Object.values(diff).every((part) => part === null) ? null : diff;
}

/**
 * An offer on a listing or a counter to it as counterDiff() compares it, from its stored items.
 * Null when its picks are no whole number of the listing's `units`, which only an edit since it was
 * sent causes.
 */
export function storedOfferTerms(
  offer: {
    units: number | null;
    items: readonly (Parameters<typeof tradePayment>[0][number] & {
      tokenId: number | null;
    })[];
  },
  units: ListingUnits,
): OfferTerms | null {
  const sent = (side: TradeSide) =>
    offer.items.flatMap((item) =>
      item.sender === side && item.kind === "objekt" && item.tokenId !== null ? [item.tokenId] : [],
    );
  const picks = sent("from");
  const taken = offerUnits({ picks, units: offer.units }, units);
  if (taken === null) return null;
  const payment = tradePayment(offer.items);
  return {
    units: taken,
    picks,
    given: sent("to"),
    amount: payment === null ? null : payment.amount / taken,
  };
}

/**
 * A pending offer on the poster's listing, `parentId` the offer it counters.
 * One the claimer proposed (`proposedBy: "to"`) waits on the poster, with why accepting it would be
 * refused now, null when it wouldn't; the poster's own counter (`from`) waits on the claimer.
 */
export type ListingOfferSummary = {
  tradeId: string;
  claimer: TradeParty;
  option: number;
  parentId: string | null;
  picks: ListingFeedItem[];
  given: ListingFeedItem[];
  payment: TradePayment | null;
  units: number;
  parts: TradeParts;
  expiresAt: Date;
} & ({ proposedBy: "to"; refusal: OfferRefusal<"from"> | null } | { proposedBy: "from" });

/**
 * The poster's pending offers split by whom they wait on: the claimers' offers and counters
 * the poster answers, and the poster's own counters the claimers answer, each in the order given.
 */
export function posterOffers(offers: readonly ListingOfferSummary[]) {
  return {
    received: offers.filter(
      (offer): offer is Extract<ListingOfferSummary, { proposedBy: "to" }> =>
        offer.proposedBy === "to",
    ),
    sent: offers.filter(
      (offer): offer is Extract<ListingOfferSummary, { proposedBy: "from" }> =>
        offer.proposedBy === "from",
    ),
  };
}

/**
 * A trade a claim or an accepted offer started from the poster's listing:
 * the pool objekts it took, with any copy the claimer accepted in place of
 * one, the objekts the claimer gives (`given`) and the option they were
 * for, and where it stands as My trades says it (the poster's nextStep() on
 * an accepted one).
 */
export type ListingTrade = {
  tradeId: string;
  claimer: TradeParty;
  acceptedAt: Date;
  tokenIds: number[];
  // the units a trade from a buy listing fills, null on a pool listing's
  units: number | null;
  option: number | null;
  given: InventoryObjekt[];
  payment: TradePayment | null;
} & (
  | {
      status: "accepted";
      deadlineAt: Date;
      nextStep: NextStep | null;
    }
  | { status: "disputed"; deadlineAt: Date; dispute: TradeDispute | null }
  | { status: "completed" | "cancelled" | "timed_out"; endedAt: Date }
);

/**
 * Whether a trade from the listing is live: accepted, or frozen by a
 * dispute.
 */
export function isLiveTrade(
  trade: ListingTrade,
): trade is Extract<ListingTrade, { status: (typeof liveTradeStatuses)[number] }> {
  return liveTradeStatuses.some((status) => status === trade.status);
}

/**
 * The listing's live trade that holds the pool objekt, if any.
 */
export function liveHolder(tokenId: number, trades: readonly ListingTrade[]) {
  return trades.find((trade) => isLiveTrade(trade) && trade.tokenIds.includes(tokenId));
}

/**
 * How the viewer's latest offer on a listing (`proposedBy: "to"`, `counter` when it countered the
 * poster's counter), or the poster's counter to it (`from`), ended without a trade, when someone
 * other than the viewer ended it.
 */
export type EndedOffer =
  | {
      proposedBy: "to";
      status: "declined" | "expired" | "stale";
      counter: boolean;
    }
  | { proposedBy: "from"; status: "withdrawn" | "expired" | "stale" };

/**
 * How an offer on a listing ended for its claimer (EndedOffer), or null when it didn't end, it
 * was a claim, or the claimer ended it themselves: withdrew their own, or declined the poster's
 * counter.
 */
export function endedOffer(trade: {
  status: TradeOfferStatus;
  proposedBy: TradeSide | null;
  parentId: string | null;
}): EndedOffer | null {
  switch (trade.proposedBy) {
    case "to":
      switch (trade.status) {
        case "declined":
        case "expired":
        case "stale":
          return {
            proposedBy: trade.proposedBy,
            status: trade.status,
            counter: trade.parentId !== null,
          };
        default:
          return null;
      }
    case "from":
      switch (trade.status) {
        case "withdrawn":
        case "expired":
        case "stale":
          return { proposedBy: trade.proposedBy, status: trade.status };
        default:
          return null;
      }
    case null:
      return null;
  }
}

/**
 * Where a viewer's latest trade from an open listing leaves them on its page: a pending offer
 * makes them its `offerer` whichever party proposed it, a live trade its `claimer`, and anything
 * else, or no trade, a `candidate` told how their last offer ended (endedOffer()).
 */
export function claimerStanding(
  trade:
    | {
        status: TradeOfferStatus;
        proposedBy: TradeSide | null;
        parentId: string | null;
      }
    | undefined,
):
  | { role: "offerer"; proposedBy: TradeSide }
  | { role: "claimer" }
  | { role: "candidate"; endedOffer: EndedOffer | null } {
  if (trade === undefined) return { role: "candidate", endedOffer: null };
  if (trade.status === "pending") {
    // tradeState(): every pending trade has a proposer
    if (trade.proposedBy === null) {
      throw new Error("pending trade without a proposer");
    }
    return { role: "offerer", proposedBy: trade.proposedBy };
  }
  return liveTradeStatuses.some((status) => status === trade.status)
    ? { role: "claimer" }
    : { role: "candidate", endedOffer: endedOffer(trade) };
}

/**
 * The pending offer between the viewer and the listing's poster, `parent` the offer it counters.
 * The viewer's own offer or counter (`proposedBy: "to"`) waits on the poster.
 * The poster's counter (`from`) waits on the viewer, with why their accepting it would be refused
 * now, null when it wouldn't.
 */
export type ListingOfferer = {
  tradeId: string;
  expiresAt: Date;
  picks: ListingFeedItem[];
  given: ListingFeedItem[];
  payment: TradePayment | null;
  units: number;
  parts: TradeParts;
} & (
  | { proposedBy: "to"; parent: CounterParent | null }
  | {
      proposedBy: "from";
      parent: CounterParent;
      refusal: OfferRefusal<"to"> | null;
    }
);

/**
 * What the listing page shows the signed-in viewer in place of Accept: the poster's offers and
 * trades, the viewer's own live trade (`claimer`, its deadline null while disputed) or the pending
 * offer between them and the poster (`offerer`), or for anyone else (`candidate`) what they can
 * give for each of the listing's options from the account `address` and what limits them.
 * The poster's `address` is the one the listing is posted from, which an edit keeps, and their
 * `bumpLimitEnd` when they can bump again after MAX_BUMPS on any listings, null while they can.
 */
export type ListingViewer =
  | { role: "anonymous" }
  | { role: "unlinked" }
  | { role: "closed"; tradeId: string | null }
  | {
      role: "poster";
      address: string;
      bumpLimitEnd: Date | null;
      offers: ListingOfferSummary[];
      trades: ListingTrade[];
    }
  | {
      role: "claimer";
      tradeId: string;
      deadlineAt: Date | null;
      size: TradeRatio;
    }
  | ({ role: "offerer" } & ListingOfferer)
  | {
      role: "candidate";
      address: string;
      options: CandidateOption[];
      ownAddress: boolean;
      endedOffer: EndedOffer | null;
    };

/**
 * What the counter sheet starts from for a pending offer on a listing, read for the side countering
 * it (`by`), always at the claimer's pinned account.
 * `listing` is the listing at the offer's option, its `updatedAt` the counter's `seen`, and
 * `claimer.unusable` the claimer's objekts that can't be traded now, without why.
 * `offer.picked` is the claimer's tokens allocated afresh to the want rows, leaving out one the
 * indexer no longer knows or that fits no row now.
 */
export type CounterContext = {
  by: TradeSide;
  listing: ListingAt;
  claimer: { address: string; option: CandidateOption; unusable: number[] };
  offer: {
    units: number;
    offered: number[];
    picked: ListingPick[][];
    amount: number | null;
  };
};

export type Candidate = Extract<ListingViewer, { role: "candidate" }>;

/**
 * What a candidate sees in place of Accept: the poster's side stopping any
 * claim (ListingStop's `blocked`, or their own address); the pool all in
 * trades for now (`busy`); or the picker.
 */
export function candidatePanel(
  listing: { stop: ListingStop | null },
  viewer: Pick<Candidate, "ownAddress">,
) {
  if (listing.stop === "blocked" || viewer.ownAddress) {
    return "blocked";
  }
  return listing.stop === "busy" ? "busy" : "picker";
}

/**
 * Picking a pool objekt, or taking it back: a picked one comes out, and
 * one more goes in while there's room, else it takes the place of the
 * earliest pick, so a tap swaps which objekt the viewer gets.
 */
export function toggleOffered(picked: readonly number[], tokenId: number, count: number) {
  if (picked.includes(tokenId)) {
    return picked.filter((shown) => shown !== tokenId);
  }
  return [...picked, tokenId].slice(-count);
}

/**
 * The first of a pending offer's picks that went to someone else, which
 * stops the poster accepting it: another trade holds it now, or one took
 * it out of the pool. Null while every pick is still in the pool and in no
 * trade.
 */
export function takenPick<TPick extends { tokenId: number }>(
  picks: readonly TPick[],
  listing: { items: readonly Pick<ListingItem, "tokenId" | "availability">[] },
) {
  const held = new Set(
    poolItems(listing).flatMap((item) =>
      item.availability.kind === "in_trade" ? [] : [item.tokenId],
    ),
  );
  return picks.find((pick) => !held.has(pick.tokenId)) ?? null;
}

/**
 * Where one of the objekts on the poster's own listing stands, with who
 * has it (PoolAvailability): `in_trade` names the claimer of the live trade
 * from the listing holding it, or null when a trade from elsewhere does;
 * `sent` is one the poster already sent in a live trade from the listing,
 * naming its claimer; `traded` names the claimer of the completed trade it
 * went in; and `gone` is one that left the pool in neither, so it left the
 * poster's account.
 */
export type PoolStanding =
  | { kind: "free" }
  | { kind: "in_trade"; claimer: TradeParty | null }
  | { kind: "sent"; claimer: TradeParty }
  | { kind: "traded"; claimer: TradeParty }
  | { kind: "gone" }
  | { kind: "blocked"; reason: PoolBlockReason };

/**
 * Where a listing objekt stands for its poster (PoolStanding), from the
 * listing's trades, newest first. An objekt that left the pool went in the
 * newest trade holding it that was accepted by then and hadn't ended
 * before, so one that was traded, came back in an edit and then left the
 * poster's account is gone rather than traded again.
 */
export function poolStanding(
  item: Pick<ListingItem, "tokenId" | "availability">,
  trades: readonly ListingTrade[],
): PoolStanding {
  const { availability } = item;
  switch (availability.kind) {
    case "free":
    case "blocked":
      return availability;
    case "in_trade":
      return {
        kind: "in_trade",
        claimer: liveHolder(item.tokenId, trades)?.claimer ?? null,
      };
    case "traded": {
      const left = availability.at.getTime();
      const trade = trades.find(
        (held) =>
          held.tokenIds.includes(item.tokenId) &&
          held.acceptedAt.getTime() <= left &&
          !("endedAt" in held && held.endedAt.getTime() < left),
      );
      switch (trade?.status) {
        case "accepted":
        case "disputed":
          return { kind: "sent", claimer: trade.claimer };
        case "completed":
          return { kind: "traded", claimer: trade.claimer };
        default:
          return { kind: "gone" };
      }
    }
  }
}

export const posterTabs = ["listing", "offers", "trades"] as const;
export type PosterTab = (typeof posterTabs)[number];

/**
 * The listing page's search: the tab the poster has open on their own
 * listing. Everyone else sees the one page whatever it says.
 */
export const listingSearchSchema = z.object({
  tab: z.enum(posterTabs).default("listing").catch("listing"),
});

export const listingSearchDefaults = {
  tab: "listing",
} satisfies z.infer<typeof listingSearchSchema>;

type Poster = Extract<ListingViewer, { role: "poster" }>;

/**
 * The tabs on the poster's own listing, each with what it counts.
 * Offers, there while the listing takes offers, counts the pending ones waiting on the poster, not
 * their own counters, and Trades the live ones.
 * An edit turns pending offers stale, so a listing that stopped taking offers has none.
 */
export function posterTabCounts(
  listing: { takesOffers: boolean },
  viewer: Pick<Poster, "offers" | "trades">,
) {
  const tabs: { tab: PosterTab; count: number }[] = [{ tab: "listing", count: 0 }];
  if (listing.takesOffers) {
    tabs.push({
      tab: "offers",
      count: posterOffers(viewer.offers).received.length,
    });
  }
  tabs.push({ tab: "trades", count: viewer.trades.filter(isLiveTrade).length });
  return tabs;
}

/**
 * The tab the poster's listing shows: the one the URL asks for while the
 * listing has it, else Listing, as for Offers once the listing no longer
 * takes offers.
 */
export function shownPosterTab(
  requested: PosterTab,
  tabs: readonly { tab: PosterTab }[],
): PosterTab {
  return tabs.some(({ tab }) => tab === requested) ? requested : "listing";
}

/**
 * How the listing page heads what the listing asks for beside the viewer's
 * panel: "You're looking for" for the poster, and the listing's own
 * "Looking for" for everyone else. The picker heads its rows itself.
 */
export type WantsHeading = "you_look_for" | "looking_for";
