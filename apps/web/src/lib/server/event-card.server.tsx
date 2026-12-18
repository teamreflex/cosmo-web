import EventCardImage from "@/components/og/event-card-image";
import { getObjektFrontImageUrl } from "@/lib/client/objekt-util";
import { $fetchArtists } from "@/lib/functions/artists";
import { db } from "@/lib/server/db";
import { indexer } from "@/lib/server/db/indexer";
import { fetchCardImages, renderOgCard } from "@/lib/server/og-card.server";
import { EVENT_CARD_MAX_OBJEKTS, eventDates } from "@/lib/universal/event-card";
import type { EventCard } from "@/lib/universal/event-card";
import { collections } from "@apollo/database/indexer/schema";
import { collectionData } from "@apollo/database/web/schema";
import { eventTypes } from "@apollo/database/web/types";
import { eq, inArray, sql } from "drizzle-orm";

/**
 * Gather everything an event card shows, with a random few of its objekts, so
 * a new pick is drawn each time the cached image expires.
 */
export async function fetchEventCard(
  slug: string,
): Promise<EventCard | undefined> {
  const event = await db.query.events.findFirst({
    where: { slug },
    with: { era: true },
  });
  if (event === undefined) return undefined;

  // the window counts every row of the event before the limit applies
  const picked = await db
    .select({
      slug: collectionData.collectionId,
      total: sql`count(*) over()::int`.mapWith(Number),
    })
    .from(collectionData)
    .where(eq(collectionData.eventId, event.id))
    .orderBy(sql`random()`)
    .limit(EVENT_CARD_MAX_OBJEKTS);

  const objekts =
    picked.length === 0
      ? []
      : await indexer
          .select({
            slug: collections.slug,
            frontImage: collections.frontImage,
            frontImageVersion: collections.frontImageVersion,
          })
          .from(collections)
          .where(
            inArray(
              collections.slug,
              picked.map((row) => row.slug),
            ),
          );

  const { artists } = await $fetchArtists();
  const artist = artists[event.artist.toLowerCase()];
  const eraImage = event.era.imageUrl ?? event.era.spotifyAlbumArt;

  return {
    name: event.name,
    artist: {
      name: artist?.title ?? event.artist,
      logo: artist?.logoImageUrl ?? null,
    },
    type: eventTypes[event.eventType].label,
    dates:
      event.startDate === null
        ? null
        : eventDates(event.startDate, event.endDate),
    seasons: event.seasons,
    image: event.imageUrl ?? eraImage,
    color: event.dominantColor ?? event.era.dominantColor ?? "#8b5cf6",
    era: { name: event.era.name, image: eraImage },
    objekts: objekts.map((objekt) =>
      getObjektFrontImageUrl(objekt, "thumbnail"),
    ),
    objektCount: picked[0]?.total ?? 0,
  };
}

/**
 * Render an event card, dropping any image that failed to download.
 */
export async function renderEventCard(card: EventCard) {
  const { images, shown } = await fetchCardImages(
    [card.image, ...card.objekts],
    [card.artist.logo, card.era.image],
  );

  return await renderOgCard(
    <EventCardImage
      card={{
        ...card,
        image: shown(card.image),
        artist: { ...card.artist, logo: shown(card.artist.logo) },
        era: { ...card.era, image: shown(card.era.image) },
        objekts: card.objekts.filter((src) => shown(src) !== null),
      }}
    />,
    images,
  );
}
