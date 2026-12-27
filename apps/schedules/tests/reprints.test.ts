import { describe, expect, it } from "bun:test";
import { decideMints, type GridLock, type Mint, type Spin } from "../src/reprints";

const ALICE = "0x000000000000000000000000000000000000aaaa";
const BOB = "0x000000000000000000000000000000000000bbbb";
const START = Date.parse("2026-12-28T12:00:00Z");

function at(seconds: number) {
  return new Date(START + seconds * 1000);
}

function mint(tokenId: string, seconds: number, overrides: Partial<Mint> = {}): Mint {
  return {
    tokenId,
    to: ALICE,
    timestamp: at(seconds),
    como: 1,
    slug: "atom01-seoyeon-101z",
    artist: "triples",
    season: "Atom01",
    member: "SeoYeon",
    class: "First",
    ...overrides,
  };
}

function reward(tokenId: string, seconds: number, overrides: Partial<Mint> = {}) {
  return mint(tokenId, seconds, { como: 0, ...overrides });
}

function special(tokenId: string, seconds: number, overrides: Partial<Mint> = {}) {
  return mint(tokenId, seconds, { class: "Special", ...overrides });
}

function spin(tokenId: string, seconds: number, overrides: Partial<Spin> = {}): Spin {
  return {
    tokenId,
    from: ALICE,
    timestamp: at(seconds),
    artist: "triples",
    season: "Atom01",
    isReprint: false,
    ...overrides,
  };
}

function lock(tokenId: string, seconds: number, overrides: Partial<GridLock> = {}): GridLock {
  return {
    tokenId,
    owner: ALICE,
    timestamp: at(seconds),
    artist: "triples",
    season: "Atom01",
    member: "SeoYeon",
    isReprint: false,
    ...overrides,
  };
}

/**
 * Each mint's outcome, as `<how it was decided> <RS or original>`, by token id.
 */
function outcomes(
  mints: Mint[],
  { spins = [], locks = [] }: { spins?: Spin[]; locks?: GridLock[] },
) {
  return Object.fromEntries(
    decideMints(mints, { spins, locks }).map(({ tokenId, decidedBy, isReprint }) => [
      tokenId,
      `${decidedBy} ${isReprint ? "RS" : "original"}`,
    ]),
  );
}

describe("mints that paid COMO", () => {
  it("takes a First or a Double as bought", () => {
    expect(outcomes([mint("1", 0), mint("2", 0, { class: "Double", como: 2 })], {})).toEqual({
      "1": "bought RS",
      "2": "bought RS",
    });
  });

  it("doesn't take another class as bought", () => {
    expect(outcomes([mint("1", 0, { class: "Premier", como: 2 })], {})).toEqual({
      "1": "unknown original",
    });
  });
});

describe("redeemed QR coupons", () => {
  const coupon = {
    slug: "binary01-heejin-312z",
    artist: "artms",
    season: "Binary01",
    member: "HeeJin",
    class: "Double",
  };

  it("doesn't take one as bought, unlike an ordinary Double with the same number", () => {
    expect(
      outcomes(
        [
          mint("1", 0, { ...coupon, como: 2 }),
          mint("2", 0, {
            slug: "binary01-seoyeon-312z",
            season: "Binary01",
            class: "Double",
            como: 2,
          }),
        ],
        {},
      ),
    ).toEqual({ "1": "unknown original", "2": "bought RS" });
  });

  it("still pairs one without COMO with its spin", () => {
    expect(
      outcomes([reward("2", 10, coupon)], {
        spins: [spin("1", 0, { artist: "artms", season: "Binary01", isReprint: true })],
      }),
    ).toEqual({ "2": "spun RS" });
  });
});

describe("spin rewards", () => {
  it("copies an RS objekt's flag, and records the spin", () => {
    expect(
      decideMints([reward("2", 10)], { spins: [spin("1", 0, { isReprint: true })], locks: [] }),
    ).toEqual([
      {
        tokenId: "2",
        mintedAt: at(10),
        como: 0,
        decidedBy: "spun",
        isReprint: true,
        spunTokenId: "1",
      },
    ]);
  });

  /**
   * A physical objekt and one minted before the sale are never decided, so both arrive here
   * without a decision, however late the physical one was scanned.
   */
  it("isn't RS when the spun objekt was never decided", () => {
    expect(
      outcomes([reward("3", 10), reward("4", 60)], {
        spins: [spin("physical", 0), spin("minted-before-the-sale", 50)],
      }),
    ).toEqual({ "3": "spun original", "4": "spun original" });
  });

  it("follows a chain that starts in the same batch", () => {
    expect(
      outcomes([mint("1", 0), reward("2", 20), reward("3", 40)], {
        spins: [spin("1", 10), spin("2", 30)],
      }),
    ).toEqual({ "1": "bought RS", "2": "spun RS", "3": "spun RS" });
  });

  it("gives the newer of two open spins the first reward, and the older the next", () => {
    expect(
      decideMints([reward("3", 10), reward("4", 12)], {
        spins: [spin("1", 0, { isReprint: true }), spin("2", 5)],
        locks: [],
      }),
    ).toMatchObject([
      { tokenId: "3", isReprint: false, spunTokenId: "2" },
      { tokenId: "4", isReprint: true, spunTokenId: "1" },
    ]);
  });

  it.each([
    ["the shortest wait", 3, "spun RS"],
    ["a shorter one", 2, "unknown original"],
    ["the longest wait", 3600, "spun RS"],
    ["a longer one", 3601, "unknown original"],
  ])("judges a spin by its wait: %s", (_, seconds, outcome) => {
    expect(
      outcomes([reward("2", seconds)], { spins: [spin("1", 0, { isReprint: true })] }),
    ).toEqual({ "2": outcome });
  });

  it.each([
    ["account", { from: BOB }],
    ["artist", { artist: "artms" }],
    ["season", { season: "Binary01" }],
  ])("ignores a spin of another %s", (_, other) => {
    expect(
      outcomes([reward("2", 10)], { spins: [spin("1", 0, { isReprint: true, ...other })] }),
    ).toEqual({ "2": "unknown original" });
  });
});

describe("grid rewards", () => {
  it("is RS when any First locked for the grid is", () => {
    expect(
      outcomes([special("9", 1)], { locks: [lock("1", 0), lock("2", 0, { isReprint: true })] }),
    ).toEqual({ "9": "grid RS" });
  });

  it("isn't RS when none is", () => {
    expect(outcomes([special("9", 1)], { locks: [lock("1", 0), lock("2", 0)] })).toEqual({
      "9": "grid original",
    });
  });

  it("counts a First bought in the same batch", () => {
    expect(outcomes([mint("1", 0), special("9", 60)], { locks: [lock("1", 60)] })).toEqual({
      "1": "bought RS",
      "9": "grid RS",
    });
  });

  // the timing of 0x440ac5…'s two Divine02 Sullin grids on 2026-12-08
  it("tells two grids of one member apart when a reward is as near to both", () => {
    expect(
      outcomes([special("8", 3), special("9", 9)], {
        locks: [lock("1", 0, { isReprint: true }), lock("2", 6)],
      }),
    ).toEqual({ "8": "grid RS", "9": "grid original" });
  });

  it.each([
    ["locks 10 seconds after", 10, "grid RS"],
    ["locks 11 seconds after", 11, "unknown original"],
  ])("looks for a grid's locks around its reward: %s", (_, seconds, outcome) => {
    expect(
      outcomes([special("9", 0)], { locks: [lock("1", seconds, { isReprint: true })] }),
    ).toEqual({ "9": outcome });
  });

  it.each([
    ["account", { owner: BOB }],
    ["artist", { artist: "artms" }],
    ["season", { season: "Binary01" }],
    ["member", { member: "YooYeon" }],
  ])("ignores the locks of another %s", (_, other) => {
    expect(
      outcomes([special("9", 0)], { locks: [lock("1", 0, { isReprint: true, ...other })] }),
    ).toEqual({ "9": "unknown original" });
  });

  it("takes a Special without COMO as a spin reward", () => {
    expect(
      outcomes([special("9", 10, { como: 0 })], {
        spins: [spin("1", 0)],
        locks: [lock("2", 10, { isReprint: true })],
      }),
    ).toEqual({ "9": "spun original" });
  });
});
