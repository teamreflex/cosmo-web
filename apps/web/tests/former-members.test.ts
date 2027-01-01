import type { CosmoMemberBFF } from "@apollo/cosmo/types/artists";
import { describe, expect, it } from "bun:test";
import { membersAt } from "../src/lib/universal/former-members";

function member(name: string, alias: string): CosmoMemberBFF {
  return {
    id: 0,
    name,
    units: "",
    alias,
    profileImageUrl: "",
    backgroundImageUrl: "",
    order: 0,
    createdAt: "",
    updatedAt: "",
    mainObjektImageUrl: null,
    artistId: "idntt",
    primaryColorHex: "",
  };
}

describe("membersAt", () => {
  it.each([
    ["2026-12-31T14:59:59Z", ["DoHun", "JuHo", "YoonSung", "Kenshiro"]],
    ["2026-12-31T15:00:00Z", ["DoHun", "Kenshiro", "YoonSung"]],
  ])("puts whoever had id6 first at %s", (date, expected) => {
    const members = [
      member("DoHun", "id1"),
      member("Kenshiro", "id6"),
      member("JuHo", "id6"),
      // never listed by COSMO, so there is no date they left
      member("YoonSung", "leeyoonsung"),
    ];
    expect(membersAt(members, date).map(({ name }) => name)).toEqual(expected);
  });
});
