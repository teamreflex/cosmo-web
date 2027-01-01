import type { CosmoArtistWithMembersBFF, CosmoMemberBFF } from "@apollo/cosmo/types/artists";

type FormerMember = {
  // when COSMO removed them, after which their alias is free for a new member
  removedAt?: string;
  // the photo is a path under public/, which withFormerMembers() makes a URL
  member: CosmoMemberBFF;
};

/**
 * Members with objekts that COSMO doesn't list: those it has removed, as it last returned them, and
 * the candidates of idntt's find id Gravity who weren't chosen, whom it never listed.
 */
const FORMER_MEMBERS: FormerMember[] = [
  {
    removedAt: "2027-01-01T00:00:00+09:00",
    member: {
      id: 35,
      name: "JuHo",
      units: "unevermet",
      alias: "id6",
      profileImageUrl: "/members/juho.webp",
      backgroundImageUrl: "",
      order: 6,
      createdAt: "2025-07-11T15:09:29.308Z",
      updatedAt: "2026-12-03T09:46:27.070Z",
      mainObjektImageUrl: null,
      artistId: "idntt",
      primaryColorHex: "#FF833E",
    },
  },
  { member: findIdCandidate(-1, "HyeongJun", "kihyeongjun", "#49A252") },
  { member: findIdCandidate(-2, "DongHyuk", "yoodonghyuk", "#711337") },
  { member: findIdCandidate(-3, "JeongHan", "kimjeonghan", "#E96533") },
  { member: findIdCandidate(-4, "YoonSung", "leeyoonsung", "#C94133") },
];

/**
 * A find id Gravity candidate in the shape of a COSMO member. The alias is what the polls call
 * them, the id is negative to stay clear of COSMO's, and the order puts them after every member.
 */
function findIdCandidate(
  id: number,
  name: string,
  alias: string,
  primaryColorHex: string,
): CosmoMemberBFF {
  return {
    id,
    name,
    units: "",
    alias,
    profileImageUrl: `/members/${name.toLowerCase()}.webp`,
    backgroundImageUrl: "",
    order: 1000,
    createdAt: "2026-10-18T00:00:00.000Z",
    updatedAt: "2026-10-18T00:00:00.000Z",
    mainObjektImageUrl: null,
    artistId: "idntt",
    primaryColorHex,
  };
}

/**
 * Whether COSMO leaves the member out of its artists. No two members share a name.
 */
export function isFormerMember({ name }: Pick<CosmoMemberBFF, "name">) {
  return FORMER_MEMBERS.some(({ member }) => member.name === name);
}

/**
 * Add an artist's former members to the ones COSMO lists, because their objekts still exist. One
 * COSMO removed goes back in the place they had, after any current member with the same order.
 * Their photos are on `origin`, and need it because share cards download them.
 */
export function withFormerMembers(
  artist: CosmoArtistWithMembersBFF,
  origin: string,
): CosmoArtistWithMembersBFF {
  return {
    ...artist,
    artistMembers: [
      ...artist.artistMembers,
      ...FORMER_MEMBERS.filter(({ member }) => member.artistId === artist.id).map(({ member }) => ({
        ...member,
        profileImageUrl: `${origin}${member.profileImageUrl}`,
      })),
    ].toSorted((a, b) => a.order - b.order),
  };
}

/**
 * An artist's members as a poll that started on the date means them, for finding one by name or
 * alias. A former member's alias passes to a new one, so before they left it means them, and after
 * that the new member. The new one comes last in an older poll, which can still name them: idntt's
 * Kenshiro was a candidate in the find id Gravity before taking id6.
 */
export function membersAt(members: CosmoMemberBFF[], date: string) {
  const notYetRemoved = FORMER_MEMBERS.filter(
    ({ removedAt }) => removedAt === undefined || new Date(date) < new Date(removedAt),
  ).map(({ member }) => member);
  const tookAliasLater = (member: CosmoMemberBFF) =>
    !isFormerMember(member) && notYetRemoved.some(({ alias }) => alias === member.alias);

  return members
    .filter(
      (member) => !isFormerMember(member) || notYetRemoved.some(({ name }) => name === member.name),
    )
    .toSorted((a, b) => Number(tookAliasLater(a)) - Number(tookAliasLater(b)));
}
