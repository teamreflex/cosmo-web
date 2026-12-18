import EventsPageCardImage from "@/components/og/events-page-card-image";
import { db } from "@/lib/server/db";
import { fetchCardImages, renderOgCard } from "@/lib/server/og-card.server";
import type { EventsPageCard } from "@/lib/universal/events-page-card";
import { kstDays } from "@/lib/universal/og-card";
import { WINDOW_LIST_ROWS } from "@/lib/universal/page-window";

/**
 * Gather what the events page's card lists: the ended events that started most recently, each as
 * the page's list shows it.
 */
export async function fetchEventsPageCard(): Promise<EventsPageCard> {
  const ended = await db.query.events.findMany({
    where: { startDate: { isNotNull: true }, endDate: { lt: new Date() } },
    columns: {
      name: true,
      imageUrl: true,
      dominantColor: true,
      startDate: true,
      endDate: true,
      seasons: true,
      eventType: true,
    },
    orderBy: { startDate: "desc" },
    limit: WINDOW_LIST_ROWS,
    with: {
      era: {
        columns: {
          name: true,
          imageUrl: true,
          spotifyAlbumArt: true,
          dominantColor: true,
        },
      },
    },
  });

  return {
    // the filter above leaves every date set; this narrows their types
    events: ended.flatMap((event) => {
      if (event.startDate === null || event.endDate === null) return [];
      const eraImage = event.era.imageUrl ?? event.era.spotifyAlbumArt;
      return [
        {
          name: event.name,
          image: event.imageUrl ?? eraImage,
          color: event.dominantColor ?? event.era.dominantColor,
          dates: kstDays(event.startDate, event.endDate),
          era: { name: event.era.name, image: eraImage },
          seasons: event.seasons,
          type: event.eventType,
        },
      ];
    }),
  };
}

/**
 * Render the events page's card, dropping any image that failed to download.
 */
export async function renderEventsPageCard(card: EventsPageCard) {
  const { images, shown } = await fetchCardImages(
    card.events.map((event) => event.image),
    card.events.map((event) => event.era.image),
  );

  return await renderOgCard(
    <EventsPageCardImage
      card={{
        events: card.events.map((event) => ({
          ...event,
          image: shown(event.image),
          era: { ...event.era, image: shown(event.era.image) },
        })),
      }}
    />,
    images,
  );
}
