import ObjektCardImage from "@/components/og/objekt-card-image";
import { m } from "@/i18n/messages";
import {
  collectionEdition,
  getObjektBackImageUrl,
  getObjektFrontImageUrl,
} from "@/lib/client/objekt-util";
import { $fetchArtists } from "@/lib/functions/artists";
import { indexer } from "@/lib/server/db/indexer";
import { fetchCardImages, renderOgCard } from "@/lib/server/og-card.server";
import { parseColour } from "@/lib/universal/colour";
import {
  copiesLabel,
  objektInk,
  objektNameLabel,
} from "@/lib/universal/objekt-card";
import type { ObjektCard } from "@/lib/universal/objekt-card";
import { Objekt } from "@/lib/universal/objekt-conversion";
import { objektCardName } from "@/lib/universal/og-card";
import { collections, collectionStats } from "@apollo/database/indexer/schema";
import { eq, sql } from "drizzle-orm";

/**
 * Gather what a collection's card shows. The copy count is the objekt dialog's, kept by the
 * indexer's triggers in `collection_stats` rather than counted. Undefined for an unknown slug.
 */
export async function fetchObjektCard(
  slug: string,
): Promise<ObjektCard | undefined> {
  const [row] = await indexer
    .select({
      collection: collections,
      copies: sql`coalesce(${collectionStats.objektCount}, 0)::int`.mapWith(
        Number,
      ),
    })
    .from(collections)
    .leftJoin(collectionStats, eq(collectionStats.collectionId, collections.id))
    .where(eq(collections.slug, slug))
    .comment({ fn: "fetchObjektCard" });
  if (row === undefined) return undefined;

  const collection = Objekt.fromIndexer(row.collection);
  const { artists } = await $fetchArtists();
  const artist = artists[collection.artist];
  // white stands in for a background colour the metadata garbled past reading
  const background = parseColour(collection.backgroundColor) ?? "#ffffff";

  return {
    name: objektCardName(collection),
    nameLabel: objektNameLabel(collection),
    artist: {
      name: artist?.title ?? collection.artistName,
      logo: artist?.logoImageUrl ?? null,
    },
    class: collection.class,
    edition: collectionEdition(collection),
    season: collection.season,
    type:
      collection.onOffline === "online"
        ? m.filter_online_digital()
        : m.filter_online_physical(),
    copies: row.copies.toLocaleString("en"),
    copiesLabel: copiesLabel(row.copies, collection.onOffline),
    unobtainable: row.collection.unobtainable,
    background,
    ink: objektInk(parseColour(collection.textColor), background),
    front: getObjektFrontImageUrl(collection, "thumbnail"),
    back: {
      // a collection whose metadata never carried a back image stores an empty URL
      image:
        collection.backImage === "" ? null : getObjektBackImageUrl(collection),
      artist: collection.artist,
      member: collection.member,
      class: collection.class,
      season: collection.season,
    },
  };
}

/**
 * Render a collection's card. A front that failed to download draws a placeholder, and a back
 * image that failed draws the recreated back in its place.
 */
export async function renderObjektCard(card: ObjektCard) {
  const { images, shown } = await fetchCardImages(
    [card.front, card.back.image],
    [card.artist.logo],
  );

  return await renderOgCard(
    <ObjektCardImage
      card={{
        ...card,
        front: shown(card.front),
        back: { ...card.back, image: shown(card.back.image) },
        artist: { ...card.artist, logo: shown(card.artist.logo) },
      }}
    />,
    images,
  );
}
