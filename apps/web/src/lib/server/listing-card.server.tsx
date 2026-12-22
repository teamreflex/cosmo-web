import ListingCardImage from "@/components/og/listing-card-image";
import { m } from "@/i18n/messages";
import { getLocale } from "@/i18n/runtime";
import { formatRatings } from "@/lib/client/feedback";
import { getObjektFrontImageUrl } from "@/lib/client/objekt-util";
import {
  askingPriceText,
  formatAmount,
  formatCount,
  listingTypeLabels,
  listingTypesOfListing,
  onOfflineLabel,
  pillRatio,
  rangeArtist,
  rangeMember,
} from "@/lib/client/trade-listings";
import { $fetchArtists } from "@/lib/functions/artists";
import { fetchCardImages, renderOgCard } from "@/lib/server/og-card.server";
import { readPublicListing } from "@/lib/server/trades/detail.server";
import { parseColour } from "@/lib/universal/colour";
import { formatPercentPositive } from "@/lib/universal/feedback";
import { cardImages, cardScene, FAN_CARDS } from "@/lib/universal/listing-card";
import type {
  CardObjekt,
  CardOffering,
  CardPoster,
  CardPrice,
  CardRange,
  CardWant,
  ListingCard,
} from "@/lib/universal/listing-card";
import { artistName, type Objekt } from "@/lib/universal/objekt-conversion";
import { objektCardName } from "@/lib/universal/og-card";
import { getSeasonColor } from "@/lib/universal/seasons";
import {
  hasRatio,
  type ListingFeedWant,
  listingPaymentTerms,
  poolItems,
  stillWanted,
  type TradeListing,
} from "@/lib/universal/trade-listings";
import type { ListingPayment } from "@apollo/trades/payment";
import type { ObjektAttributes, RangeFilter } from "@apollo/trades/range";
import { accountName, isAddress } from "@apollo/util";

type Roster = {
  members: ReadonlyMap<string, { photo: string; color: string }>;
  logos: ReadonlyMap<string, string>;
};

/**
 * Gather what a listing's card shows from its public side alone: the poster,
 * their rating, the listing's types and ratio, what it offers and each
 * option of what it asks for, never its note or how it stands. An open
 * listing draws the objekts still in its pool, a closed one everything it
 * offered, so a filled listing's card isn't empty. Undefined for an id that
 * isn't a listing.
 */
export async function fetchListingCard(
  id: string,
): Promise<ListingCard | undefined> {
  const read = await readPublicListing(id);
  if (read === null) return undefined;
  const { listing } = read;

  const { artists } = await $fetchArtists();
  const roster: Roster = {
    members: new Map(
      Object.values(artists).flatMap((artist) =>
        artist.artistMembers.map(
          (member) =>
            [
              member.name,
              {
                photo: member.profileImageUrl,
                color: member.primaryColorHex,
              },
            ] satisfies [string, unknown],
        ),
      ),
    ),
    logos: new Map(
      Object.entries(artists).map(([key, artist]) => [
        key,
        artist.logoImageUrl,
      ]),
    ),
  };

  // an open listing's card asks for what the poster still needs
  const terms = {
    units: listing.units,
    options:
      listing.state.status === "open"
        ? stillWanted(listing.options)
        : listing.options,
  };
  const ratio = pillRatio(terms, listing.items.length);

  return {
    types: listingTypesOfListing(terms).map((type) => ({
      type,
      label: listingTypeLabels[type](),
    })),
    poster: cardPoster(listing),
    offering: cardOffering(listing),
    options: terms.options.map((option) => ({
      wants: option.wants.map((want) => cardWant(want, roster)),
      price:
        option.payment?.side === "to"
          ? cardPrice(option.payment, offerLines(option.payment))
          : null,
    })),
    ratio: ratio === null ? null : { give: ratio.give, get: ratio.get },
  };
}

/**
 * The poster as the listing page names them, their COSMO username, else
 * their Apollo username, else "Deleted user", with their rating in the
 * feed's words when they have one.
 */
function cardPoster(
  listing: Pick<TradeListing, "poster" | "cosmoUsername" | "rep">,
): CardPoster {
  const name = listing.cosmoUsername ?? listing.poster?.username;
  if (name === undefined) {
    return { kind: "deleted", name: m.common_deleted_user() };
  }
  const { rep } = listing;
  return {
    kind: isAddress(name) ? "address" : "user",
    name: accountName(name),
    rating:
      rep === null
        ? null
        : rep.percent === null
          ? formatRatings(rep.count)
          : m.feedback_badge_compact({
              percent: formatPercentPositive(rep.percent, getLocale(), 0),
              count: formatCount(rep.count),
            }),
  };
}

/**
 * What the listing offers: a buy listing's payment for each unit, or the
 * objekts drawn, the pool's of an open listing and every one a closed
 * listing offered, with the poster's payment on top.
 */
function cardOffering(listing: TradeListing): CardOffering {
  const terms = listingPaymentTerms(listing.options);
  const posterPays = terms?.side === "from" ? terms : null;
  if (listing.units.kind === "buy" && posterPays !== null) {
    return {
      kind: "buy",
      price: cardPrice(posterPays, [
        // "each · open to offers", as the feed words a buy listing's price
        ...(posterPays.amount === null
          ? []
          : [
              [m.listing_payment_each_unit(), ...offerLines(posterPays)].join(
                " · ",
              ),
            ]),
        m.market_listings_buying_up_to({ count: listing.units.maxUnits }),
      ]),
    };
  }
  const pool = poolItems(listing);
  const offered =
    listing.state.status === "open" && pool.length > 0 ? pool : listing.items;
  return {
    kind: "objekts",
    objekts: offered
      .slice(0, FAN_CARDS)
      .map((item) => cardObjekt(item.collection, item.attributes)),
    count: offered.length,
    serial: offered[0]?.serial ?? null,
    unit:
      listing.units.kind === "pool" &&
      hasRatio(listing.units.unitSize, listing.items.length)
        ? listing.units.unitSize
        : null,
    payment: posterPays === null ? null : askingPriceText(posterPays),
  };
}

/**
 * A payment as the site words it: its price or "Make an offer", and beside
 * objekts its price as one phrase or "your offer".
 */
function cardPrice(payment: ListingPayment, lines: string[]): CardPrice {
  return payment.amount === null
    ? {
        amount: m.listing_payment_offer_only(),
        priced: false,
        lines,
        beside: m.listing_payment_your_offer(),
      }
    : {
        amount: formatAmount(payment.amount, payment.currency),
        priced: true,
        lines,
        beside: askingPriceText(payment),
      };
}

// that an asking price also takes offers
function offerLines(payment: ListingPayment) {
  return payment.mode === "price_or_offer" && payment.amount !== null
    ? [m.listing_payment_open_to_offers_tag()]
    : [];
}

/**
 * An objekt named and pictured from its collection, or from the values the
 * listing copied when the indexer doesn't know it.
 */
function cardObjekt(
  collection: Objekt.Collection | null,
  attributes: ObjektAttributes,
): CardObjekt {
  return {
    name: objektCardName(collection ?? attributes),
    image:
      collection === null
        ? null
        : getObjektFrontImageUrl(collection, "thumbnail"),
    frame: collection === null ? null : parseColour(collection.backgroundColor),
  };
}

function cardWant(want: ListingFeedWant, roster: Roster): CardWant {
  switch (want.kind) {
    case "exact":
      return {
        kind: "exact",
        count: want.count,
        objekt: cardObjekt(want.collection, want.objekt),
      };
    case "choice":
      return {
        kind: "choice",
        count: want.count,
        objekts: want.options.map(({ collection, ...attributes }) =>
          cardObjekt(collection, attributes),
        ),
      };
    case "range":
      return {
        kind: "range",
        count: want.count,
        ranges: want.ranges.map((filter) => cardRange(filter, roster)),
      };
  }
}

/**
 * One range pictured as the site pictures a range row, judged on its own:
 * the photo and colour of the one member it names, else the logo of the one
 * artist, else neither. Its values read as the feed's chips name them.
 */
function cardRange(filter: RangeFilter, roster: Roster): CardRange {
  const memberName = rangeMember([filter]);
  const member =
    memberName === null ? undefined : roster.members.get(memberName);
  const artist = rangeArtist([filter]);
  const [season, ...seasons] = filter.season;
  return {
    picture:
      member?.photo ??
      (artist === null
        ? null
        : (roster.logos.get(artist.toLowerCase()) ?? null)),
    color: member?.color ?? null,
    lead:
      filter.member.length > 0
        ? filter.member.join(" / ")
        : filter.artist.length > 0
          ? filter.artist.map(artistName).join(" / ")
          : null,
    season:
      season === undefined
        ? null
        : seasons.length === 0
          ? { text: season, color: getSeasonColor(season) }
          : {
              text: m.listing_chip_seasons({ count: filter.season.length }),
              color: null,
            },
    details: [
      filter.collectionNo,
      filter.class,
      filter.on_offline.map(onOfflineLabel),
    ].flatMap((values) => (values.length === 0 ? [] : [values.join(" / ")])),
  };
}

/**
 * Render a listing card, drawing a placeholder for any image that failed to
 * download.
 */
export async function renderListingCard(card: ListingCard) {
  const scene = cardScene(card, m.listing_slip_any_one_of());
  const sources = cardImages(card, scene);
  const { images, shown } = await fetchCardImages(sources.all, sources.ranges);
  return await renderOgCard(
    <ListingCardImage card={card} scene={scene} shown={shown} />,
    images,
  );
}
