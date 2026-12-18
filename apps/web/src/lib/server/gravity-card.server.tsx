import GravityCardImage from "@/components/og/gravity-card-image";
import { $fetchArtists } from "@/lib/functions/artists";
import { db } from "@/lib/server/db";
import { indexer } from "@/lib/server/db/indexer";
import { indexedPoll, pollVotes } from "@/lib/server/gravity.server";
import { fetchCardImages, renderOgCard } from "@/lib/server/og-card.server";
import {
  bannerFit,
  resultsFinal,
  roundLabel,
} from "@/lib/universal/gravity-card";
import type { GravityCard } from "@/lib/universal/gravity-card";
import { kstRange } from "@/lib/universal/og-card";
import { votes } from "@apollo/database/indexer/schema";
import { count, countDistinct, sql } from "drizzle-orm";

/**
 * Gather what a gravity's card shows of one round: the one `poll` names, otherwise the one the
 * gravity page opens on. Everything is read from the web database and the indexer, so a card
 * never asks COSMO for more than the artists the site already caches. Undefined for an unknown
 * gravity or artist, or a round that isn't one of the gravity's.
 */
export async function fetchGravityCard(
  artist: string,
  id: number,
  poll: string | null,
): Promise<GravityCard | undefined> {
  const gravity = await db.query.gravities.findFirst({
    where: { artist, cosmoId: id },
    with: { polls: { orderBy: { cosmoId: "asc" } } },
  });
  if (gravity === undefined) return undefined;

  const now = new Date();
  // a round without dates predates the columns, and runs as long as its gravity
  const ends = (round: (typeof gravity.polls)[number]) =>
    round.endDate ?? gravity.endDate;
  // the page opens on the first round that has closed, as findPoll() picks it
  const position =
    poll === null
      ? Math.max(
          gravity.polls.findIndex((round) => ends(round) <= now),
          0,
        )
      : gravity.polls.findIndex((round) => String(round.cosmoId) === poll);
  const round = gravity.polls[position];
  if (round === undefined) return undefined;

  const { artists } = await $fetchArtists();
  const cosmoArtist = artists[gravity.artist.toLowerCase()];
  if (cosmoArtist === undefined) return undefined;

  const candidates = await db.query.gravityPollCandidates.findMany({
    where: { cosmoGravityPollId: round.cosmoId },
    columns: { candidateId: true, title: true },
    orderBy: { candidateId: "asc" },
  });

  const card = {
    artist: { name: cosmoArtist.title, logo: cosmoArtist.logoImageUrl },
    type: gravity.gravityType,
    banner: gravity.image,
    round:
      gravity.polls.length > 1
        ? roundLabel(round.title, position + 1, gravity.polls.length)
        : null,
  };
  // a round is dated by its own run, and a gravity of one round by the gravity's
  const range =
    gravity.polls.length > 1
      ? { start: round.startDate ?? gravity.startDate, end: ends(round) }
      : { start: gravity.startDate, end: gravity.endDate };
  const pending: GravityCard = {
    ...card,
    state: {
      kind: "candidates",
      dates: kstRange(range.start, range.end),
      candidates: candidates.map((candidate) => candidate.title),
    },
  };
  if (now < ends(round)) return pending;

  const filter = pollVotes(
    await indexedPoll({
      cosmoId: round.cosmoId,
      pollIdOnChain: round.pollIdOnChain,
      gravity: {
        cosmoId: gravity.cosmoId,
        artist: gravity.artist,
        endDate: gravity.endDate,
      },
    }),
  );
  const rollup = await indexer
    .select({
      candidateId: votes.candidateId,
      votes: count(),
      como: sql<number>`sum(${votes.amount})::bigint`.mapWith(Number),
    })
    .from(votes)
    .where(filter)
    .groupBy(votes.candidateId)
    .comment({ fn: "fetchGravityCard" });
  if (
    !resultsFinal(
      ends(round),
      now,
      rollup.find((row) => row.candidateId === null)?.votes ?? 0,
    )
  ) {
    return pending;
  }

  const [voters] = await indexer
    .select({ count: countDistinct(votes.from) })
    .from(votes)
    .where(filter)
    .comment({ fn: "fetchGravityCard" });
  const como = new Map(rollup.map((row) => [row.candidateId, row.como]));

  return {
    ...card,
    state: {
      kind: "results",
      voters: voters?.count ?? 0,
      candidates: candidates.map((candidate) => ({
        title: candidate.title,
        como: como.get(candidate.candidateId) ?? 0,
      })),
    },
  };
}

/**
 * Render a gravity's card, dropping any image that failed to download.
 */
export async function renderGravityCard(card: GravityCard) {
  const { images, shown } = await fetchCardImages(
    [card.banner],
    [card.artist.logo],
  );
  const banner = images.find((image) => image.src === card.banner);
  // the header alone says how large a banner is, without decoding it
  const size =
    banner === undefined ? null : await new Bun.Image(banner.data).metadata();

  return await renderOgCard(
    <GravityCardImage
      card={{
        ...card,
        banner: shown(card.banner),
        artist: { ...card.artist, logo: shown(card.artist.logo) },
      }}
      bannerFit={size === null ? "cover" : bannerFit(size.width, size.height)}
    />,
    images,
  );
}
