import type { CosmoArtistWithMembersBFF, CosmoMemberBFF } from "@apollo/cosmo/types/artists";

/**
 * Members COSMO has removed from its artists, as it last returned them.
 */
const FORMER_MEMBERS: CosmoMemberBFF[] = [
  {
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
];

/**
 * Put an artist's former members back in the places they had, because their objekts still exist.
 * Where a current member has the same order, the current one comes first.
 */
export function withFormerMembers(artist: CosmoArtistWithMembersBFF): CosmoArtistWithMembersBFF {
  return {
    ...artist,
    artistMembers: [
      ...artist.artistMembers,
      ...FORMER_MEMBERS.filter((member) => member.artistId === artist.id),
    ].toSorted((a, b) => a.order - b.order),
  };
}
