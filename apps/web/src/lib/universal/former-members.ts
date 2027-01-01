import type { CosmoArtistWithMembersBFF, CosmoMemberBFF } from "@apollo/cosmo/types/artists";

type FormerMember = {
  // when COSMO removed them, after which their alias is free for a new member
  removedAt: string;
  // as COSMO last returned them
  member: CosmoMemberBFF;
};

/**
 * Members COSMO has removed from its artists.
 */
const FORMER_MEMBERS: FormerMember[] = [
  {
    removedAt: "2027-01-01T00:00:00+09:00",
    member: {
      id: 35,
      name: "JuHo",
      units: "unevermet",
      alias: "id6",
      profileImageUrl: "https://static.cosmo.fans/uploads/member-profile/idntt-주호.jpg",
      backgroundImageUrl: "",
      order: 6,
      createdAt: "2025-07-11T15:09:29.308Z",
      updatedAt: "2026-12-03T09:46:27.070Z",
      mainObjektImageUrl: null,
      artistId: "idntt",
      primaryColorHex: "#FF833E",
    },
  },
];

/**
 * Whether COSMO has removed the member. No two members share a name.
 */
export function isFormerMember({ name }: Pick<CosmoMemberBFF, "name">) {
  return FORMER_MEMBERS.some(({ member }) => member.name === name);
}

/**
 * Put an artist's former members back in the places they had, because their objekts still exist.
 * Where a current member has the same order, the current one comes first.
 */
export function withFormerMembers(artist: CosmoArtistWithMembersBFF): CosmoArtistWithMembersBFF {
  return {
    ...artist,
    artistMembers: [
      ...artist.artistMembers,
      ...FORMER_MEMBERS.map(({ member }) => member).filter(
        (member) => member.artistId === artist.id,
      ),
    ].toSorted((a, b) => a.order - b.order),
  };
}

/**
 * An artist's members with each alias held by whoever had it on the date. A former member's alias
 * passes to a new one, so before they left it means them, and after that the new member.
 */
export function membersAt(members: CosmoMemberBFF[], date: string) {
  const notYetRemoved = FORMER_MEMBERS.filter(
    ({ removedAt }) => new Date(date) < new Date(removedAt),
  ).map(({ member }) => member);

  return members.filter((member) =>
    isFormerMember(member)
      ? notYetRemoved.some(({ name }) => name === member.name)
      : notYetRemoved.every(({ alias }) => alias !== member.alias),
  );
}
