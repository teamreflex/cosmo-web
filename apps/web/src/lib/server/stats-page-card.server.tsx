import StatsPageCardImage from "@/components/og/stats-page-card-image";
import { indexer } from "@/lib/server/db/indexer";
import { fetchCollectionTotal } from "@/lib/server/objekts/filter-data.server";
import {
  fetchCardArtists,
  fetchCardImages,
  renderOgCard,
} from "@/lib/server/og-card.server";
import type { StatsPageCard } from "@/lib/universal/stats-page-card";
import {
  collections,
  collectionStats,
  transfers,
} from "@apollo/database/indexer/schema";
import { count, getTableName, sql } from "drizzle-orm";

/**
 * Gather the stats page's all-time figures without counting the objekt or transfer tables, which
 * takes seconds: objekts from the trigger-kept per-collection counts, collections from the index's
 * cached total, and transfers from Postgres' row estimate, which the card rounds down.
 */
export async function fetchStatsPageCard(): Promise<StatsPageCard> {
  const [totals] = await indexer
    .select({
      objekts: sql`coalesce(sum(${collectionStats.objektCount}), 0)`.mapWith(
        Number,
      ),
      transfers:
        sql`(select reltuples from pg_class where oid = ${getTableName(transfers)}::regclass)`.mapWith(
          Number,
        ),
    })
    .from(collectionStats)
    .comment({ fn: "fetchStatsPageCard" });
  const byArtist = await indexer
    .select({ artist: collections.artist, collections: count() })
    .from(collections)
    .groupBy(collections.artist)
    .comment({ fn: "fetchStatsPageCard" });

  return {
    objekts: totals?.objekts ?? 0,
    collections: await fetchCollectionTotal(),
    transfers: totals?.transfers ?? 0,
    artists: (await fetchCardArtists()).map((artist) => ({
      ...artist,
      collections:
        byArtist.find((row) => row.artist === artist.id.toLowerCase())
          ?.collections ?? 0,
    })),
  };
}

/**
 * Render the stats page's card, dropping any logo that failed to download.
 */
export async function renderStatsPageCard(card: StatsPageCard) {
  const { images, shown } = await fetchCardImages(
    [],
    card.artists.map((artist) => artist.logo),
  );

  return await renderOgCard(
    <StatsPageCardImage
      card={{
        ...card,
        artists: card.artists.map((artist) => ({
          ...artist,
          logo: shown(artist.logo),
        })),
      }}
    />,
    images,
  );
}
