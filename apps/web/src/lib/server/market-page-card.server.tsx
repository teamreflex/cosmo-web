import MarketPageCardImage from "@/components/og/market-page-card-image";
import { getObjektFrontImageUrl } from "@/lib/client/objekt-util";
import { indexer } from "@/lib/server/db/indexer";
import { fetchCardImages, renderOgCard } from "@/lib/server/og-card.server";
import type {
  MarketPageCard,
  MarketPageCardObjekt,
} from "@/lib/universal/market-page-card";
import { objektCode } from "@/lib/universal/og-card";
import { collections } from "@apollo/database/indexer/schema";
import { inArray } from "drizzle-orm";

type FixedObjekt = {
  slug: string;
  season: string;
  collectionNo: string;
};

type FixedTrade = {
  member: string;
  artist: string;
  rating: string;
  offers: FixedObjekt;
  asks: FixedObjekt;
};

/**
 * The card's trades, invented and fixed so nothing on it goes stale: a member of each artist
 * trading one of their own objekts for another, rated 100% by as many people as the day of the
 * month of their birthday.
 */
const TRADES: FixedTrade[] = [
  {
    member: "HeeJin",
    artist: "artms",
    rating: "100% · 19",
    offers: {
      slug: "atom02-heejin-203z",
      season: "Atom02",
      collectionNo: "203Z",
    },
    asks: {
      slug: "atom02-heejin-504z",
      season: "Atom02",
      collectionNo: "504Z",
    },
  },
  {
    member: "SeoYeon",
    artist: "triples",
    rating: "100% · 6",
    offers: {
      slug: "binary02-seoyeon-349z",
      season: "Binary02",
      collectionNo: "349Z",
    },
    asks: {
      slug: "atom01-seoyeon-101z",
      season: "Atom01",
      collectionNo: "101Z",
    },
  },
  {
    member: "DoHun",
    artist: "idntt",
    rating: "100% · 3",
    offers: {
      slug: "winter26-dohun-201a",
      season: "Winter26",
      collectionNo: "201A",
    },
    asks: {
      slug: "spring26-dohun-101z",
      season: "Spring26",
      collectionNo: "101Z",
    },
  },
];

/**
 * Gather what the market's card shows: its fixed trades, with each objekt's front looked up by
 * its collection. An objekt the indexer doesn't know keeps its name and draws without a picture.
 */
export async function fetchMarketPageCard(): Promise<MarketPageCard> {
  const fronts = await indexer
    .select({
      slug: collections.slug,
      frontImage: collections.frontImage,
      frontImageVersion: collections.frontImageVersion,
    })
    .from(collections)
    .where(
      inArray(
        collections.slug,
        TRADES.flatMap((trade) => [trade.offers.slug, trade.asks.slug]),
      ),
    )
    .comment({ fn: "fetchMarketPageCard" });

  const cardObjekt = (
    trade: FixedTrade,
    objekt: FixedObjekt,
  ): MarketPageCardObjekt => {
    const front = fronts.find((row) => row.slug === objekt.slug);
    return {
      member: trade.member,
      code: objektCode({ ...objekt, artist: trade.artist }),
      image: front === undefined ? null : getObjektFrontImageUrl(front, "xs"),
    };
  };

  return {
    trades: TRADES.map((trade) => ({
      poster: trade.member,
      rating: trade.rating,
      offers: cardObjekt(trade, trade.offers),
      asks: cardObjekt(trade, trade.asks),
    })),
  };
}

/**
 * Render the market's card, dropping any image that failed to download.
 */
export async function renderMarketPageCard(card: MarketPageCard) {
  const { images, shown } = await fetchCardImages(
    card.trades.flatMap((trade) => [trade.offers.image, trade.asks.image]),
  );
  const objekt = (side: MarketPageCardObjekt) => ({
    ...side,
    image: shown(side.image),
  });

  return await renderOgCard(
    <MarketPageCardImage
      card={{
        trades: card.trades.map((trade) => ({
          ...trade,
          offers: objekt(trade.offers),
          asks: objekt(trade.asks),
        })),
      }}
    />,
    images,
  );
}
