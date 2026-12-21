import type { Objekt } from "./objekt-conversion";

export type ProgressCollection = Objekt.Collection & { unobtainable: boolean };

export type ObjektProgression = {
  collection: ProgressCollection;
  obtained: boolean;
};

/**
 * One season and class cell of a member's breakdown. total and progress count
 * obtainable collections; unobtainable counts the owned ones that aren't.
 */
export type SeasonProgress = {
  key: string;
  season: string;
  class: string;
  total: number;
  progress: number;
  unobtainable: number;
  collections: ObjektProgression[];
};

export type LeaderboardItem = {
  rank: number;
  count: number;
  nickname: string;
  address: string;
  isAddress: boolean;
};

/**
 * An address's place on a member leaderboard, shared with everyone on the same count.
 * collectors is everyone holding at least one of the member's obtainable collections for the same filters.
 */
export type ProgressRank = {
  rank: number;
  collectors: number;
  count: number;
};

/**
 * Distinct obtainable collections an address holds of a member, out of the member's total.
 */
export type MemberCompletion = {
  member: string;
  count: number;
  total: number;
};

export type Leaderboard = {
  total: number;
  leaderboard: LeaderboardItem[];
};

export type ProcessingArtistStats = {
  artistName: string;
  seasons: Map<string, number>;
  members: Map<string, number>;
  classes: Map<string, number>;
};

export type ArtistStats = {
  artistName: string;
  seasons: Stat[];
  members: Stat[];
  classes: Stat[];
};

export type Stat = {
  name: string;
  count: number;
};

/**
 * How many of the top members the progress overview shows.
 */
export const TOP_MEMBERS = 5;

/**
 * The members the progress overview leads with, each with its completion: those `isMember`
 * accepts, leaving out units and groups, by completion and then by objekts owned.
 * A member without completion, as one owned only through classes progress leaves out, counts as
 * none complete.
 */
export function topMembers(
  members: Stat[],
  completion: MemberCompletion[],
  isMember: (name: string) => boolean,
) {
  const completionMap = new Map(completion.map((c) => [c.member, c]));
  const ratio = (c: MemberCompletion | undefined) =>
    c ? c.count / c.total : 0;

  return members
    .filter((stat) => isMember(stat.name))
    .map((stat) => ({ ...stat, completion: completionMap.get(stat.name) }))
    .toSorted(
      (a, b) => ratio(b.completion) - ratio(a.completion) || b.count - a.count,
    )
    .slice(0, TOP_MEMBERS);
}
