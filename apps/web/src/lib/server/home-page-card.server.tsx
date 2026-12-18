import HomePageCardImage from "@/components/og/home-page-card-image";
import { getObjektFrontImageUrl } from "@/lib/client/objekt-util";
import { indexer } from "@/lib/server/db/indexer";
import { fetchCollectionTotal } from "@/lib/server/objekts/filter-data.server";
import { withObjektIndexSort } from "@/lib/server/objekts/filters.server";
import {
  fetchCardArtists,
  fetchCardImages,
  renderOgCard,
} from "@/lib/server/og-card.server";
import { HOME_PAGE_CARD_OBJEKTS } from "@/lib/universal/home-page-card";
import type { HomePageCard } from "@/lib/universal/home-page-card";
import { collections } from "@apollo/database/indexer/schema";

/**
 * Gather what the objekt index's card shows: the artists, the index's total, and the collections
 * the index opens on.
 */
export async function fetchHomePageCard(): Promise<HomePageCard> {
  const newest = await withObjektIndexSort(
    indexer
      .select({
        slug: collections.slug,
        frontImage: collections.frontImage,
        frontImageVersion: collections.frontImageVersion,
      })
      .from(collections)
      .$dynamic(),
    "newest",
  )
    .limit(HOME_PAGE_CARD_OBJEKTS)
    .comment({ fn: "fetchHomePageCard" });

  return {
    artists: await fetchCardArtists(),
    total: await fetchCollectionTotal(),
    objekts: newest.map((collection) =>
      getObjektFrontImageUrl(collection, "xs"),
    ),
  };
}

/**
 * Render the objekt index's card, dropping any image that failed to download.
 */
export async function renderHomePageCard(card: HomePageCard) {
  const { images, shown } = await fetchCardImages(
    card.objekts,
    card.artists.map((artist) => artist.logo),
  );

  return await renderOgCard(
    <HomePageCardImage
      card={{
        ...card,
        artists: card.artists.map((artist) => ({
          ...artist,
          logo: shown(artist.logo),
        })),
        objekts: card.objekts.filter((src) => shown(src) !== null),
      }}
    />,
    images,
  );
}
