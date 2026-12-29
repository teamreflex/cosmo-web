import { describe, expect, test } from "bun:test";
import { posterBlocked } from "../src/lib/server/trades/poster.server";

const primary = "0xA5848873c7aB6189989dD8534EECf4295b00A98d";
const extra = "0x8F3C000000000000000000000000000000a1d2";

const poster = (addresses: string[]) => ({
  banned: false,
  banExpires: null,
  marketBannedAt: null,
  marketBanExpires: null,
  cosmoAccounts: addresses.map((address) => ({ address })),
});

describe("posterBlocked", () => {
  test("a listing from any of the poster's accounts, whatever its case", () => {
    expect(posterBlocked(poster([primary, extra]), extra.toLowerCase())).toBe(false);
  });

  test("a listing from an address the poster no longer holds", () => {
    expect(posterBlocked(poster([primary]), extra)).toBe(true);
  });

  test("a listing whose poster is banned from the market", () => {
    expect(posterBlocked({ ...poster([primary]), marketBannedAt: new Date() }, primary)).toBe(true);
  });
});
