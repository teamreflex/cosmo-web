import { luminance, mix } from "./colour";
import { fitDisplay } from "./og-card";
import type { ProgressRank } from "./progress";

/**
 * Bump whenever the card's look changes. It's part of the image URL, so
 * Discord and Cloudflare fetch the new design instead of a cached copy.
 */
export const PROGRESS_CARD_VERSION = 1;

/**
 * Image path for a profile's progress card: the member's card when a member
 * is given, otherwise the overview.
 */
export function progressCardPath(identifier: string, member?: string) {
  return `/api/og/progress/${encodeURIComponent(identifier)}?${new URLSearchParams(
    member === undefined
      ? { v: String(PROGRESS_CARD_VERSION) }
      : { member, v: String(PROGRESS_CARD_VERSION) },
  )}`;
}

export type ProgressCardProfile = {
  /** Username, or the shortened address for an account without one. */
  name: string;
  isAddress: boolean;
};

export type ProgressCardMember = {
  name: string;
  /** `#rrggbb`, the member's colour in COSMO. */
  color: string;
  photo: string | null;
};

/**
 * One member on the overview's podium. A member owned only through classes
 * progress leaves out has no completion, and shows its objekt count instead.
 */
export type PodiumMember = ProgressCardMember & {
  completion: { owned: number; total: number } | null;
  objekts: number;
};

export type ProgressCard = { profile: ProgressCardProfile } & (
  | {
      kind: "member";
      member: ProgressCardMember;
      artist: { name: string; logo: string | null };
      /** Distinct obtainable collections owned, as the progress page counts them. */
      owned: number;
      total: number;
      /** Null when the profile owns none of the member's collections. */
      rank: ProgressRank | null;
    }
  | {
      kind: "overview";
      objekts: number;
      collections: number;
      /** The overview's top members, best first. */
      members: PodiumMember[];
    }
);

type Standing = { collectors: number } & (
  { kind: "rank"; rank: number } | { kind: "top"; percent: number }
);

/**
 * Which standing is worth leading with: the rank itself inside the top 999,
 * the top percentage (rounded up) inside the top 10%, otherwise none.
 */
export function progressStanding(rank: ProgressRank | null): Standing | null {
  if (rank === null) return null;
  const { collectors } = rank;
  if (rank.rank <= 999) return { kind: "rank", rank: rank.rank, collectors };
  const percent = Math.ceil((rank.rank / collectors) * 100);
  return percent <= 10 ? { kind: "top", percent, collectors } : null;
}

export type MemberPill = { kind: "collected" | "complete"; text: string };

export type MemberFigures = {
  figure: string;
  caption: string;
  pills: MemberPill[];
};

const format = (value: number) => value.toLocaleString("en-US");

/**
 * The member card's big figure, the line under it and its pills. A standing
 * leads when there's one worth printing, with the count collected and, from
 * 10% up, the completion as pills; otherwise the count collected leads alone,
 * so no card prints "0%". A profile that owns none of the member's
 * collections reads "none yet".
 */
export function memberFigures(card: {
  member: { name: string };
  owned: number;
  total: number;
  rank: ProgressRank | null;
}): MemberFigures {
  const standing = progressStanding(card.rank);
  if (standing === null) {
    return {
      figure: card.owned === 0 ? "none yet" : format(card.owned),
      caption: `of ${format(card.total)} ${card.member.name} objekts collected`,
      pills: [],
    };
  }

  const percent = Math.floor((card.owned / card.total) * 100);
  const collected = {
    kind: "collected",
    text: `${format(card.owned)} / ${format(card.total)} collected`,
  } satisfies MemberPill;
  return {
    figure:
      standing.kind === "rank"
        ? `#${format(standing.rank)}`
        : `top ${standing.percent}%`,
    caption: `of ${format(standing.collectors)} ${card.member.name} collectors`,
    pills:
      percent >= 10
        ? [collected, { kind: "complete", text: `${percent}% complete` }]
        : [collected],
  };
}

/**
 * Size of the member card's big figure, as large as fits its 640px column.
 */
export function figureSize(figure: string) {
  return fitDisplay(figure, 230, 640);
}

/**
 * Luminance under which a member's colour is too dark to read on the card's
 * dark ground.
 */
const DARK = 0.08;

/**
 * A member's colour as text or a ring on the dark ground: a dark colour is
 * lifted halfway to white.
 */
export function onDark(color: string) {
  return luminance(color) < DARK ? mix(color, "#ffffff", 0.5) : color;
}

/**
 * The thin line around a member's ring, light around a dark colour so the
 * ring stands off the ground.
 */
export function ringOutline(color: string, alpha: number) {
  return luminance(color) < DARK
    ? "rgba(255, 255, 255, 0.35)"
    : `rgba(20, 21, 25, ${alpha})`;
}

/**
 * The colour the blurred photo is multiplied over: the member's colour pulled
 * toward the card's ground, lighter colours further, so white text holds.
 */
export function backdropBase(color: string) {
  const light = luminance(color);
  return mix(color, "#141519", light > 0.3 ? 0.55 : light > 0.12 ? 0.35 : 0.1);
}

/**
 * Places on the podium from left to right, 0 being the best, for each count of
 * members: the best stands in the middle with the next two either side.
 */
const PODIUM_ORDER = [[0], [1, 0], [1, 0, 2], [3, 1, 0, 2], [3, 1, 0, 2, 4]];
const PODIUM_SIZES = [260, 196, 196, 150, 150];
const PODIUM_COLUMN = 232;

export type PodiumSpot = {
  member: PodiumMember;
  /** Horizontal centre of the portrait and its label. */
  center: number;
  /** Where the portrait ends and its label starts below. */
  bottom: number;
  size: number;
  ring: number;
  nameSize: number;
  countSize: number;
};

/**
 * Where each member stands on the overview's podium, best first. A lone
 * member stands larger in the middle.
 */
export function podiumSpots(members: PodiumMember[]): PodiumSpot[] {
  const order = PODIUM_ORDER[members.length - 1] ?? [];
  const solo = members.length === 1;
  return members.map((member, place) => ({
    member,
    center: solo
      ? 600
      : 600 + (order.indexOf(place) - (members.length - 1) / 2) * PODIUM_COLUMN,
    bottom: solo ? 440 : 452,
    size: solo ? 280 : (PODIUM_SIZES[place] ?? 150),
    ring: place === 0 ? 10 : 7,
    nameSize: fitDisplay(member.name, solo ? 44 : place === 0 ? 32 : 28, 212),
    countSize: solo || place === 0 ? 44 : 38,
  }));
}
