import GravityPageCardImage from "@/components/og/gravity-page-card-image";
import { $fetchArtists } from "@/lib/functions/artists";
import { db } from "@/lib/server/db";
import { fetchCardImages, renderOgCard } from "@/lib/server/og-card.server";
import type { GravityPageCard } from "@/lib/universal/gravity-page-card";
import { kstDays } from "@/lib/universal/og-card";
import { WINDOW_LIST_ROWS } from "@/lib/universal/page-window";

/**
 * Gather what the gravity page's card lists: its latest past gravities, in the order the page's
 * list shows them.
 */
export async function fetchGravityPageCard(): Promise<GravityPageCard> {
  const past = await db.query.gravities.findMany({
    where: { endDate: { lt: new Date() } },
    columns: {
      title: true,
      image: true,
      startDate: true,
      endDate: true,
      gravityType: true,
      artist: true,
    },
    orderBy: { startDate: "desc" },
    limit: WINDOW_LIST_ROWS,
  });
  const { artists } = await $fetchArtists();

  return {
    gravities: past.map((gravity) => ({
      title: gravity.title,
      banner: gravity.image,
      dates: kstDays(gravity.startDate, gravity.endDate),
      type: gravity.gravityType,
      artistLogo: artists[gravity.artist.toLowerCase()]?.logoImageUrl ?? null,
    })),
  };
}

/**
 * Render the gravity page's card, dropping any image that failed to download.
 */
export async function renderGravityPageCard(card: GravityPageCard) {
  const { images, shown } = await fetchCardImages(
    card.gravities.map((gravity) => gravity.banner),
    card.gravities.map((gravity) => gravity.artistLogo),
  );

  return await renderOgCard(
    <GravityPageCardImage
      card={{
        gravities: card.gravities.map((gravity) => ({
          ...gravity,
          banner: shown(gravity.banner),
          artistLogo: shown(gravity.artistLogo),
        })),
      }}
    />,
    images,
  );
}
