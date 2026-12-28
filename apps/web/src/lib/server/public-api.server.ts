import { env } from "@/lib/env/client";
import { $fetchTokenBalances } from "@/lib/functions/como";
import { remember } from "@/lib/server/cache.server";
import { db } from "@/lib/server/db";
import { indexer } from "@/lib/server/db/indexer";
import { withMember, withTransferable } from "@/lib/server/objekts/filters.server";
import { fetchCollectionEvent, fetchPriceStats } from "@/lib/server/objekts/metadata.server";
import { readOwnedReprintIds } from "@/lib/server/objekts/reprints.server";
import { countObtainable, NON_PROGRESS_CLASSES } from "@/lib/server/progress.server";
import { Objekt } from "@/lib/universal/objekt-conversion";
import type { ObjektCollectionData, PriceStats } from "@/lib/universal/objekts";
import { hasReprint } from "@apollo/cosmo/reprints";
import { validArtists } from "@apollo/cosmo/types/common";
import {
  collectionOwners,
  collections,
  collectionStats,
  members,
  objekts,
  progressLeaderboard,
  transfers,
} from "@apollo/database/indexer/schema";
import {
  objektBackImageUrl,
  objektFrontImageUrl,
  type ObjektImageName,
  userAvatarUrl,
} from "@apollo/image";
import { addr, Addresses, isAddress, isEqual } from "@apollo/util";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  max,
  min,
  notInArray,
  type SQL,
  sql,
} from "drizzle-orm";
import * as z from "zod";

const CACHE_TTL = 60 * 15; // 15 minutes
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const FEED_PAGE_SIZE = 1000;

/**
 * How far behind the chain the transfer feed stays. The indexer can roll back blocks newer than
 * its RPC_FINALITY, 80 seconds, and a transfer it indexes again comes back under a new id.
 */
const FEED_DELAY_SECONDS = 120;

/**
 * An artist id in any casing, parsed into the lowercase id the indexer stores.
 */
export const artistSchema = z
  .string()
  .toLowerCase()
  .pipe(z.enum(validArtists.map((artist) => artist.toLowerCase())));

/**
 * An optional member filter. Absent or "All" selects every member.
 */
export const memberFilterSchema = z
  .string()
  .min(1)
  .optional()
  .transform((member) => (member === undefined || member.toLowerCase() === "all" ? null : member));

/**
 * A place in the transfer feed: the timestamp, in epoch milliseconds, and the id of the last
 * transfer a page returned, joined by an underscore.
 */
export const transferCursorSchema = z
  .string()
  .transform((cursor) => {
    const separator = cursor.indexOf("_");
    return {
      timestamp: cursor.slice(0, separator),
      id: cursor.slice(separator + 1),
    };
  })
  .pipe(
    z.object({
      // 8.64e15 is the last millisecond a Date can hold
      timestamp: z.coerce.number<string>().int().min(0).max(8.64e15),
      id: z.uuid(),
    }),
  )
  .transform(({ timestamp, id }) => ({ timestamp: new Date(timestamp), id }));

export type TransferCursor = z.infer<typeof transferCursorSchema>;

export type ResolvedUser = {
  address: string;
  nickname: string;
  // R2 key of the linked user's profile picture, null without a link or a picture
  avatar: string | null;
};

// Every copy minted, the ones the spin account holds, and the transferable ones outside it.
export type ApiCopies = {
  total: number;
  inSpin: number;
  transferable: number;
};

// A collection's image URLs, from Apollo's CDN once mirrored and from COSMO until then.
export type ApiCollectionImages = {
  // the front at full size and at 1200, 600 and 300 pixels wide
  front: Record<ObjektImageName, string>;
  // full size only, null for a collection without a back image
  back: string | null;
};

// A single collection with its images, copy counts, event metadata and listing prices.
export type ApiCollection = Objekt.Collection & {
  createdAt: string;
  accentColor: string;
  comoAmount: number;
  unobtainable: boolean;
  // whether the collection has a Reprint Series version
  hasReprint: boolean;
  images: ApiCollectionImages;
  copies: ApiCopies;
  lastTransferAt: string | null;
  data: ObjektCollectionData | undefined;
  // null while nobody lists the collection for sale
  priceStats: PriceStats | null;
};

// Per-member copy breakdown for a single collection number.
export type ApiCollectionCopies = {
  season: string;
  collectionNo: string;
  class: string;
  totalSupply: number;
  members: {
    name: string;
    color: string;
    copies: number;
    percentage: number;
  }[];
};

// A flat projection of a single owned objekt.
export type ApiUserObjekt = {
  member: string;
  season: string;
  collectionNo: string;
  class: string;
  // the collection's slug
  slug: string;
  // 600 pixels wide, from Apollo's CDN once mirrored and from COSMO until then
  frontImage: string;
  tokenId: string;
  serial: number;
  transferable: boolean;
  // COSMO's name for a Reprint Series copy; null for any other, or a mint nobody has judged yet
  variant: "REPRINT" | null;
};

// Comparison of two users' collections (user2 is tradeable-only).
export type ApiCompareResult = {
  user1: { nickname: string; objekts: ApiUserObjekt[] };
  user2: { nickname: string; objekts: ApiUserObjekt[] };
};

// A user's full owned objekt list, including duplicates.
export type ApiObjektList = {
  nickname: string;
  objekts: ApiUserObjekt[];
};

// Owned collections vs. the full catalog for a member.
export type ApiProgress = {
  owned: { season: string; collectionNo: string }[];
  catalog: {
    season: string;
    collectionNo: string;
    class: string;
    unobtainable: boolean;
  }[];
};

export type ApiHighlightLabel = "last" | "low-serial" | "most" | "first";

export type ApiProfileHighlight = {
  label: ApiHighlightLabel;
  member: string;
  season: string;
  collectionNo: string;
  serial: number;
  frontImage: string;
  sub: string | null;
};

// Aggregated profile stats for a single wallet.
export type ApiProfile = {
  nickname: string;
  profileImageUrl: string | null;
  totalObjekts: number;
  transferableObjekts: number;
  comoBalance: string;
  collectingSince: string | null;
  classCounts: Record<string, number>;
  seasonCounts: Record<string, number>;
  memberCounts: Record<string, number>;
  favMember: string | null;
  favMemberCompletionPct: number | null;
  activity: {
    totalSent: number;
    objektsMinted: number;
    received30d: number;
    sent30d: number;
    spinCount: number;
    spinScoCount: number;
  };
  highlights: ApiProfileHighlight[];
};

// One transfer of an artist's objekt.
export type ApiTransfer = {
  id: string;
  timestamp: string;
  tokenId: string;
  from: string;
  to: string;
  // COSMO's own id for the collection, such as "Atom01 SeoYeon 101Z"
  collectionId: string;
  collectionSlug: string;
};

// One page of an artist's transfers, oldest first.
export type ApiTransferFeed = {
  transfers: ApiTransfer[];
  // where this page ends, sent back as the cursor to read on; null before the first transfer
  nextCursor: string | null;
};

// copies of a collection outside the spin account, zero for a collection without objekts
const circulating =
  sql<number>`coalesce(${collectionStats.objektCount} - ${collectionStats.spunCount}, 0)`.mapWith(
    Number,
  );

// the rows of a group that match a condition
const countWhere = (condition: SQL) =>
  sql<number>`count(*) filter (where ${condition})::int`.mapWith(Number);

/**
 * The handler for the methods a route doesn't take. Without one, Start answers them with the
 * website's HTML.
 */
export function methodNotAllowed(allow: "GET, HEAD" | "POST") {
  return () =>
    Response.json({ error: "method not allowed" }, { status: 405, headers: { Allow: allow } });
}

/**
 * Resolve a COSMO username or address into its account.
 */
export async function resolveUser(input: string): Promise<ResolvedUser | undefined> {
  const identifier = input.trim();

  const account = await db.query.cosmoAccounts.findFirst({
    where: isAddress(identifier) ? { address: identifier } : { username: identifier },
    columns: { username: true, address: true },
    with: { user: { columns: { avatar: true } } },
  });

  // SPIN holds millions of objekts, so reading its holdings isn't supported
  if (!account || isEqual(account.address, Addresses.SPIN)) {
    return undefined;
  }

  return {
    address: addr(account.address),
    nickname: account.username,
    avatar: account.user?.avatar ?? null,
  };
}

/**
 * Look up a single collection by its slug, with its images, copy counts, last transfer, event and
 * listing prices.
 */
export async function getCollection(slug: string): Promise<ApiCollection | undefined> {
  const [result] = await indexer
    .select({ row: collections, stats: collectionStats })
    .from(collections)
    .leftJoin(collectionStats, eq(collectionStats.collectionId, collections.id))
    .where(eq(collections.slug, slug))
    .comment({ fn: "api.getCollection" });

  if (!result) {
    return undefined;
  }

  const { row, stats } = result;
  const collection = Objekt.fromIndexer(row);
  // a collection whose metadata never carried a back image stores an empty URL
  const back = objektBackImageUrl(env.VITE_CDN_URL, collection);

  return {
    ...collection,
    createdAt: row.createdAt.toISOString(),
    accentColor: row.accentColor,
    comoAmount: row.comoAmount,
    unobtainable: row.unobtainable,
    hasReprint: hasReprint(collection),
    images: {
      front: {
        original: objektFrontImageUrl(env.VITE_CDN_URL, collection, "original"),
        grid: objektFrontImageUrl(env.VITE_CDN_URL, collection, "grid"),
        thumbnail: objektFrontImageUrl(env.VITE_CDN_URL, collection, "thumbnail"),
        xs: objektFrontImageUrl(env.VITE_CDN_URL, collection, "xs"),
      },
      back: back === "" ? null : back,
    },
    copies: {
      // a collection without objekts has no counts
      total: stats?.objektCount ?? 0,
      inSpin: stats?.spunCount ?? 0,
      transferable: stats?.transferableCount ?? 0,
    },
    lastTransferAt: await fetchLastTransferAt(row.id),
    data: await fetchCollectionEvent(collection.slug),
    priceStats: await fetchPriceStats(collection.slug),
  };
}

/**
 * Find when a collection's last transfer was. Cached for 15 minutes.
 * A transfer stamps its objekt's received_at, so the newest is the collection's last transfer.
 * No index covers received_at, so the read visits every objekt row of the collection.
 */
async function fetchLastTransferAt(collectionId: string): Promise<string | null> {
  return remember(`api-last-transfer:${collectionId}`, CACHE_TTL, async () => {
    const [objekt] = await indexer
      .select({ last: max(objekts.receivedAt) })
      .from(objekts)
      .where(eq(objekts.collectionId, collectionId))
      .comment({ fn: "api.fetchLastTransferAt" });
    return objekt?.last?.toISOString() ?? null;
  });
}

type CopiesQuery = {
  artist: string;
  season: string;
  collectionNo: string;
};

/**
 * Count copies of a collection number per member, excluding the spin account.
 */
export async function getCollectionCopies(
  query: CopiesQuery,
): Promise<ApiCollectionCopies | undefined> {
  const rows = await indexer
    .select({
      member: collections.member,
      class: collections.class,
      color: members.primaryColorHex,
      copies: circulating,
    })
    .from(collections)
    .leftJoin(collectionStats, eq(collectionStats.collectionId, collections.id))
    .leftJoin(members, eq(members.name, collections.member))
    .where(
      and(
        eq(collections.artist, query.artist),
        eq(collections.season, query.season),
        eq(collections.collectionNo, query.collectionNo),
      ),
    )
    .comment({ fn: "api.getCollectionCopies" });

  const first = rows[0];
  if (!first) {
    return undefined;
  }

  const total = rows.reduce((sum, row) => sum + row.copies, 0);

  return {
    season: query.season,
    collectionNo: query.collectionNo,
    class: first.class,
    totalSupply: total,
    members: rows
      .filter((row) => row.copies > 0)
      .map((row) => ({
        name: row.member,
        color: row.color ?? "#000000",
        copies: row.copies,
        percentage: round2((row.copies / total) * 100),
      }))
      .sort((a, b) => b.copies - a.copies),
  };
}

type UserObjektsQuery = {
  artist: string;
  member: string | null;
  transferableOnly: boolean;
};

/**
 * Fetch every objekt of an artist owned by an address as flat projections, including duplicates,
 * ordered by member, season, collection number and serial.
 * Intentionally unbounded: compare and duplicates consumers need the complete holdings list in
 * one response, so there is no pagination or limit.
 */
export async function fetchUserObjekts(
  address: string,
  query: UserObjektsQuery,
): Promise<ApiUserObjekt[]> {
  const isHeld = and(
    eq(collectionOwners.owner, address),
    eq(collections.artist, query.artist),
    ...withMember(query.member === null ? null : [query.member]),
  );

  // the collections the address holds, in the order the list has them
  const held = await indexer
    .select({
      id: collections.id,
      member: collections.member,
      season: collections.season,
      collectionNo: collections.collectionNo,
      class: collections.class,
      slug: collections.slug,
      frontImage: collections.frontImage,
      frontImageVersion: collections.frontImageVersion,
    })
    .from(collectionOwners)
    .innerJoin(collections, eq(collectionOwners.collectionId, collections.id))
    .where(isHeld)
    .orderBy(collections.member, collections.season, collections.collectionNo)
    .comment({ fn: "api.fetchUserObjekts" });

  /**
   * Read without their collections' columns, which would be sent again for every copy: on a large
   * account that takes longer than finding the rows.
   */
  const copies = Map.groupBy(
    await indexer
      .select({
        collectionId: objekts.collectionId,
        tokenId: objekts.id,
        serial: objekts.serial,
        transferable: objekts.transferable,
      })
      .from(objekts)
      .where(
        and(
          eq(objekts.owner, address),
          ...withTransferable(query.transferableOnly),
          inArray(
            objekts.collectionId,
            indexer
              .select({ id: collectionOwners.collectionId })
              .from(collectionOwners)
              .innerJoin(collections, eq(collectionOwners.collectionId, collections.id))
              .where(isHeld),
          ),
        ),
      )
      .comment({ fn: "api.fetchUserObjekts" }),
    (copy) => copy.collectionId,
  );

  const reprints = await readOwnedReprintIds(address);

  return held.flatMap(({ id, frontImageVersion, ...collection }) => {
    const frontImage = objektFrontImageUrl(
      env.VITE_CDN_URL,
      { ...collection, frontImageVersion },
      "thumbnail",
    );
    return (copies.get(id) ?? [])
      .sort((a, b) => a.serial - b.serial)
      .map(({ tokenId, serial, transferable }) => ({
        ...collection,
        frontImage,
        tokenId,
        serial,
        transferable,
        variant: reprints.has(tokenId) ? "REPRINT" : null,
      }));
  });
}

type ProgressQuery = {
  artist: string;
  member: string;
  season: string | null;
  class: string | null;
};

/**
 * Fetch a member's catalog and the collections of it an address owns, both scoped to the same
 * optional season and class filters. Without a class filter the catalog is what progress counts.
 */
export async function getProgress(address: string, query: ProgressQuery): Promise<ApiProgress> {
  const rows = await indexer
    .select({
      season: collections.season,
      collectionNo: collections.collectionNo,
      class: collections.class,
      unobtainable: collections.unobtainable,
      owned: sql<boolean>`${collectionOwners.owner} is not null`,
    })
    .from(collections)
    .leftJoin(
      collectionOwners,
      and(eq(collectionOwners.collectionId, collections.id), eq(collectionOwners.owner, address)),
    )
    .where(
      and(
        eq(collections.artist, query.artist),
        eq(collections.member, query.member),
        ...(query.season !== null ? [eq(collections.season, query.season)] : []),
        query.class !== null
          ? eq(collections.class, query.class)
          : notInArray(collections.class, NON_PROGRESS_CLASSES),
      ),
    )
    .comment({ fn: "api.getProgress" });

  return {
    owned: rows
      .filter((row) => row.owned)
      .map(({ season, collectionNo }) => ({ season, collectionNo })),
    catalog: rows.map(({ owned: _, ...collection }) => collection),
  };
}

type TransferFeedQuery = {
  artist: string;
  // leaves out transfers before this time
  since?: Date;
  cursor?: TransferCursor;
};

/**
 * Fetch one page of an artist's transfers, oldest first, from a time or from after a cursor.
 * A page never changes once served, so a consumer that keeps its cursor misses nothing.
 * Both timestamp bounds also keep Postgres on the (timestamp, id) index: given the cursor's
 * open-ended range alone, a cached plan sorts the whole table for every page.
 */
export async function fetchTransferFeed({
  artist,
  since,
  cursor,
}: TransferFeedQuery): Promise<ApiTransferFeed> {
  const rows = await indexer
    .select({
      id: transfers.id,
      timestamp: transfers.timestamp,
      tokenId: transfers.tokenId,
      from: transfers.from,
      to: transfers.to,
      collectionId: collections.collectionId,
      collectionSlug: collections.slug,
    })
    .from(transfers)
    .innerJoin(collections, eq(transfers.collectionId, collections.id))
    .where(
      and(
        eq(collections.artist, artist),
        /**
         * An artist's first transfer creates its first collection, so the artist has no transfer
         * before that collection. Without this bound, a read from the start walks every earlier
         * transfer of the other artists.
         */
        gte(
          transfers.timestamp,
          indexer
            .select({ first: min(collections.createdAt) })
            .from(collections)
            .where(eq(collections.artist, artist)),
        ),
        /**
         * Timestamps are whole seconds that several blocks share and ids are random, so a
         * transfer indexed later can sort before one already served in the same second.
         * A second is only served once it is older than the blocks the indexer can still roll
         * back and a later transfer exists, which means the indexer has moved past it.
         */
        sql`${transfers.timestamp} < least(now() - ${FEED_DELAY_SECONDS} * interval '1 second', (select max(${transfers.timestamp}) from ${transfers}))`,
        ...(since ? [gte(transfers.timestamp, since)] : []),
        ...(cursor
          ? [
              sql`(${transfers.timestamp}, ${transfers.id}) > (${cursor.timestamp}::timestamptz, ${cursor.id})`,
            ]
          : []),
      ),
    )
    .orderBy(transfers.timestamp, transfers.id)
    .limit(FEED_PAGE_SIZE)
    .comment({ fn: "api.fetchTransferFeed" });

  const last = rows.at(-1) ?? cursor;

  return {
    transfers: rows.map((row) => ({
      ...row,
      timestamp: row.timestamp.toISOString(),
    })),
    nextCursor: last ? `${last.timestamp.getTime()}_${last.id}` : null,
  };
}

/**
 * Build the aggregated profile stats for a resolved user. Cached for 15 minutes.
 */
export async function getProfile(user: ResolvedUser, artist: string): Promise<ApiProfile> {
  return remember(`api-profile:${user.address}:${artist}`, CACHE_TTL, () =>
    buildProfile(user, artist),
  );
}

async function buildProfile(user: ResolvedUser, artist: string): Promise<ApiProfile> {
  const { address } = user;
  const monthAgo = new Date(Date.now() - THIRTY_DAYS_MS);

  // the indexer reads run one after another, each on the same pool
  const owned = aggregateOwned(await fetchOwnedCollections(address, artist));
  // with nothing of the artist held, the walks below would read every objekt the address owns
  const holds = owned.total > 0;
  const newest = holds ? await fetchReceivedEnd(address, artist, "newest") : undefined;
  const oldest = holds ? await fetchReceivedEnd(address, artist, "oldest") : undefined;
  const sent = await fetchSentActivity(address, artist, monthAgo);
  const received = await fetchReceivedActivity(address, artist, monthAgo);
  const comoBalance = await fetchComoBalance(address, artist);
  const favMemberCompletionPct =
    owned.favMember !== null ? await fetchCompletion(address, owned.favMember) : null;

  return {
    nickname: user.nickname,
    profileImageUrl: user.avatar !== null ? userAvatarUrl(env.VITE_CDN_URL, user.avatar) : null,
    totalObjekts: owned.total,
    transferableObjekts: owned.transferable,
    comoBalance,
    collectingSince: oldest?.receivedAt.toISOString() ?? null,
    classCounts: owned.classCounts,
    seasonCounts: owned.seasonCounts,
    memberCounts: owned.memberCounts,
    favMember: owned.favMember,
    favMemberCompletionPct,
    activity: { ...sent, ...received },
    highlights: [
      ...(newest ? [toHighlight("last", newest, null)] : []),
      ...(owned.lowest ? [toHighlight("low-serial", owned.lowest, `#${owned.lowest.serial}`)] : []),
      ...(oldest ? [toHighlight("first", oldest, null)] : []),
      ...(owned.most ? [toHighlight("most", owned.most, `×${owned.most.copies}`)] : []),
    ],
  };
}

type OwnedCollection = Awaited<ReturnType<typeof fetchOwnedCollections>>[number];

/**
 * Fetch the collections of an artist an address owns, each with how many copies it holds, how
 * many of those are transferable and the lowest serial among them. The objekts are counted off
 * the owner's objekt index before they meet their collection, so a collection's columns are read
 * once and not once per copy.
 */
async function fetchOwnedCollections(address: string, artist: string) {
  const holdings = indexer
    .select({
      collectionId: objekts.collectionId,
      copies: count().as("copies"),
      transferable: countWhere(sql`${objekts.transferable}`).as("transferable"),
      // a group always has an objekt, so its lowest serial is never null
      serial: sql<number>`min(${objekts.serial})`.mapWith(Number).as("lowest_serial"),
    })
    .from(objekts)
    .where(eq(objekts.owner, address))
    .groupBy(objekts.collectionId)
    .as("holdings");

  /**
   * collection_owner leads the join so that each held collection is reached by its id.
   * Joined to the counts alone, Postgres scans every collection of the artist on each call.
   */
  return await indexer
    .select({
      member: collections.member,
      season: collections.season,
      collectionNo: collections.collectionNo,
      class: collections.class,
      frontImage: collections.frontImage,
      copies: holdings.copies,
      transferable: holdings.transferable,
      serial: holdings.serial,
    })
    .from(collectionOwners)
    .innerJoin(collections, eq(collectionOwners.collectionId, collections.id))
    .innerJoin(holdings, eq(holdings.collectionId, collectionOwners.collectionId))
    .where(and(eq(collectionOwners.owner, address), eq(collections.artist, artist)))
    // a fixed order, so collections that tie for a highlight resolve the same way on every call
    .orderBy(collections.member, collections.season, collections.collectionNo)
    .comment({ fn: "api.fetchOwnedCollections" });
}

/**
 * Derive the profile's counts, favorite member and the lowest-serial and most-held highlights
 * from an address's owned collections.
 */
function aggregateOwned(rows: OwnedCollection[]) {
  const classCounts: Record<string, number> = {};
  const seasonCounts: Record<string, number> = {};
  const memberCounts: Record<string, number> = {};

  let total = 0;
  let transferable = 0;
  let lowest: OwnedCollection | undefined;
  let most: OwnedCollection | undefined;

  for (const row of rows) {
    if (!NON_PROGRESS_CLASSES.includes(row.class)) {
      classCounts[row.class] = (classCounts[row.class] ?? 0) + row.copies;
    }
    seasonCounts[row.season] = (seasonCounts[row.season] ?? 0) + row.copies;
    memberCounts[row.member] = (memberCounts[row.member] ?? 0) + row.copies;
    total += row.copies;
    transferable += row.transferable;

    // equal serials go to the collection held most, and equal copies to the lower serial
    if (
      lowest === undefined ||
      row.serial < lowest.serial ||
      (row.serial === lowest.serial && row.copies > lowest.copies)
    ) {
      lowest = row;
    }
    if (
      most === undefined ||
      row.copies > most.copies ||
      (row.copies === most.copies && row.serial < most.serial)
    ) {
      most = row;
    }
  }

  return {
    total,
    transferable,
    classCounts,
    seasonCounts,
    memberCounts,
    favMember: pickFavMember(memberCounts),
    lowest,
    most: most !== undefined && most.copies >= 2 ? most : undefined,
  };
}

/**
 * Fetch the objekt of an artist an address received most recently, or the one it has held longest.
 */
async function fetchReceivedEnd(address: string, artist: string, end: "newest" | "oldest") {
  const [row] = await indexer
    .select({
      member: collections.member,
      season: collections.season,
      collectionNo: collections.collectionNo,
      frontImage: collections.frontImage,
      serial: objekts.serial,
      receivedAt: objekts.receivedAt,
    })
    .from(objekts)
    .innerJoin(collections, eq(objekts.collectionId, collections.id))
    .where(and(eq(objekts.owner, address), eq(collections.artist, artist)))
    .orderBy(end === "newest" ? desc(objekts.receivedAt) : asc(objekts.receivedAt))
    .limit(1)
    .comment({ fn: "api.fetchReceivedEnd" });

  return row;
}

type HighlightSource = Pick<
  ApiProfileHighlight,
  "member" | "season" | "collectionNo" | "serial" | "frontImage"
>;

/**
 * Build a highlight entry from an owned objekt.
 */
function toHighlight(
  label: ApiHighlightLabel,
  source: HighlightSource,
  sub: string | null,
): ApiProfileHighlight {
  return {
    label,
    member: source.member,
    season: source.season,
    collectionNo: source.collectionNo,
    serial: source.serial,
    frontImage: source.frontImage,
    sub,
  };
}

/**
 * Resolve an address's COMO balance for a single artist as a string.
 */
async function fetchComoBalance(address: string, artist: string): Promise<string> {
  const balances = await $fetchTokenBalances({ data: { address } });
  const balance = balances.find((b) => b.id.toLowerCase() === artist);
  return String(balance?.amount ?? 0);
}

/**
 * Count an address's outbound transfers of an artist's objekts, sends and spins apart.
 * Stays index-only on the sender's address index, which includes the recipient and the collection.
 */
async function fetchSentActivity(address: string, artist: string, since: Date) {
  const sent = sql`${transfers.to} not in (${Addresses.NULL}, ${Addresses.SPIN})`;
  const spun = sql`${transfers.to} = ${Addresses.SPIN}`;

  const [row] = await indexer
    .select({
      totalSent: countWhere(sent),
      sent30d: countWhere(sql`${sent} and ${gte(transfers.timestamp, since)}`),
      spinCount: countWhere(spun),
      spinScoCount: countWhere(sql`${spun} and ${collections.class} = 'Special'`),
    })
    .from(transfers)
    .innerJoin(collections, eq(transfers.collectionId, collections.id))
    .where(and(eq(transfers.from, address), eq(collections.artist, artist)))
    .comment({ fn: "api.fetchSentActivity" });

  return {
    totalSent: row?.totalSent ?? 0,
    sent30d: row?.sent30d ?? 0,
    spinCount: row?.spinCount ?? 0,
    spinScoCount: row?.spinScoCount ?? 0,
  };
}

/**
 * Count an address's inbound transfers of an artist's objekts, mints and receipts apart.
 * Stays index-only on the recipient's address index, which includes the sender and the collection.
 */
async function fetchReceivedActivity(address: string, artist: string, since: Date) {
  const minted = sql`${transfers.from} = ${Addresses.NULL}`;

  const [row] = await indexer
    .select({
      objektsMinted: countWhere(minted),
      received30d: countWhere(sql`not ${minted} and ${gte(transfers.timestamp, since)}`),
    })
    .from(transfers)
    .innerJoin(collections, eq(transfers.collectionId, collections.id))
    .where(and(eq(transfers.to, address), eq(collections.artist, artist)))
    .comment({ fn: "api.fetchReceivedActivity" });

  return {
    objektsMinted: row?.objektsMinted ?? 0,
    received30d: row?.received30d ?? 0,
  };
}

/**
 * How much of a member's obtainable collections an address owns, as a percentage, counted as the
 * progress leaderboard counts it. Null for a member with no obtainable collections.
 */
async function fetchCompletion(address: string, member: string): Promise<number | null> {
  const [standing] = await indexer
    .select({ count: progressLeaderboard.count })
    .from(progressLeaderboard)
    .where(
      and(
        eq(progressLeaderboard.owner, address),
        eq(progressLeaderboard.member, member),
        // an empty season or onOffline row is the total across all of them
        eq(progressLeaderboard.season, ""),
        eq(progressLeaderboard.onOffline, ""),
      ),
    )
    .comment({ fn: "api.fetchCompletion" });
  const total = await countObtainable({
    member,
    onlineType: null,
    season: null,
  });

  return total > 0 ? round2(((standing?.count ?? 0) / total) * 100) : null;
}

/**
 * Pick the member with the highest owned count, or null when none are owned.
 */
function pickFavMember(memberCounts: Record<string, number>): string | null {
  let favMember: string | null = null;
  let highest = 0;
  for (const [member, value] of Object.entries(memberCounts)) {
    if (value > highest) {
      highest = value;
      favMember = member;
    }
  }
  return favMember;
}

/**
 * Round a number to two decimal places.
 */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
