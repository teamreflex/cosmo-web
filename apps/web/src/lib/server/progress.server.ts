import { remember, uncached } from "@/lib/server/cache.server";
import { indexer } from "@/lib/server/db/indexer";
import { Objekt } from "@/lib/universal/objekt-conversion";
import type { ProgressCollection } from "@/lib/universal/progress";
import type { ValidOnlineType } from "@apollo/cosmo/types/common";
import {
  collectionOwners,
  collections,
  progressLeaderboard,
} from "@apollo/database/indexer/schema";
import { and, asc, count, desc, eq, notInArray } from "drizzle-orm";
import { createHash } from "node:crypto";

const CACHE_TTL = 60 * 15;

// the classes progress leaves out, as progress_leaderboard does
export const NON_PROGRESS_CLASSES = ["Welcome", "Zero"];

// the member's collections that progress counts
const progressCollections = (member: string) =>
  and(
    eq(collections.member, member),
    notInArray(collections.class, NON_PROGRESS_CLASSES),
  );

/**
 * Fetch all collections for the given member.
 * They only change when collections drop or staff edit one, so they're cached for 15 minutes.
 */
export async function fetchTotal(
  member: string,
): Promise<ProgressCollection[]> {
  // hashed because remember() lowercases its key, and some units' names differ only by case
  const hash = createHash("md5").update(member).digest("hex");
  return await remember(`progress-collections:${hash}`, CACHE_TTL, async () => {
    const rows = await indexer
      .select()
      .from(collections)
      .where(progressCollections(member))
      .comment({ fn: "fetchTotal" });
    const total = rows.map((row) => ({
      ...Objekt.fromIndexer(row),
      unobtainable: row.unobtainable,
    }));
    // the name comes from the caller, so one that names no member isn't stored
    return total.length === 0 ? uncached(total) : total;
  });
}

/**
 * Count every member's obtainable collections, the total a member's completion is out of, keyed
 * by member. Cached as fetchTotal() is, so an owner's live count can pass a total that misses
 * the newest collections.
 */
export async function fetchMemberTotals(): Promise<Record<string, number>> {
  return await remember("progress-totals", CACHE_TTL, async () => {
    const rows = await indexer
      .select({ member: collections.member, total: count() })
      .from(collections)
      .where(
        and(
          notInArray(collections.class, NON_PROGRESS_CLASSES),
          eq(collections.unobtainable, false),
        ),
      )
      .groupBy(collections.member)
      .comment({ fn: "fetchMemberTotals" });
    return Object.fromEntries(rows.map((row) => [row.member, row.total]));
  });
}

type FetchLeaderboard = {
  member: string;
  onlineType: ValidOnlineType | null;
  season: string | null;
};

/**
 * Count the member's obtainable collections for the given filters.
 */
export async function countObtainable({
  member,
  onlineType,
  season,
}: FetchLeaderboard) {
  const [row] = await indexer
    .select({ total: count() })
    .from(collections)
    .where(
      and(
        progressCollections(member),
        eq(collections.unobtainable, false),
        ...(onlineType !== null ? [eq(collections.onOffline, onlineType)] : []),
        ...(season !== null ? [eq(collections.season, season)] : []),
      ),
    )
    .comment({ fn: "countObtainable" });

  return row?.total ?? 0;
}

/**
 * Fetch the ids of the member's collections the user owns.
 * collection_owner excludes SPIN, whose progress isn't supported.
 */
export async function fetchProgress(address: string, member: string) {
  return await indexer
    .select({ collectionId: collectionOwners.collectionId })
    .from(collectionOwners)
    .innerJoin(collections, eq(collectionOwners.collectionId, collections.id))
    .where(
      and(eq(collectionOwners.owner, address), eq(collections.member, member)),
    )
    .comment({ fn: "fetchProgress" });
}

const LEADERBOARD_COUNT = 25;

/**
 * Fetch the top 25 owners of distinct obtainable collections for the given member,
 * read from the trigger-maintained leaderboard. Ties are ordered by address so the
 * ranking stays stable between requests.
 */
export async function fetchLeaderboard({
  member,
  onlineType,
  season,
}: FetchLeaderboard) {
  return await indexer
    .select({
      owner: progressLeaderboard.owner,
      count: progressLeaderboard.count,
    })
    .from(progressLeaderboard)
    .where(
      and(
        eq(progressLeaderboard.member, member),
        // an empty season or onOffline row is the total across all of them
        eq(progressLeaderboard.season, season ?? ""),
        eq(progressLeaderboard.onOffline, onlineType ?? ""),
      ),
    )
    .orderBy(desc(progressLeaderboard.count), asc(progressLeaderboard.owner))
    .limit(LEADERBOARD_COUNT)
    .comment({ fn: "fetchLeaderboard" });
}
