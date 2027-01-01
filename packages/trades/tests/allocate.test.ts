import type { ObjektVersion } from "@apollo/cosmo/reprints";
import { describe, expect, test } from "bun:test";
import {
  allocate,
  allocateUnits,
  creditTokens,
  fillsExactly,
  fitsWant,
  type InventoryObjekt,
  listingOfferRefusal,
  listingUnitsLeft,
  type OfferedToken,
  offerUnits,
  paymentFits,
  type TradeWant,
  unitsLeft,
  unitsOf,
} from "../src/allocate";
import { MAX_PER_ROW, MAX_TOTAL_WANTED } from "../src/caps";
import type { ListingUnits } from "../src/lifecycle";
import type { ListingPayment, TradePayment } from "../src/payment";
import type { RangeFilter } from "../src/range";

let nextTokenId = 1;

function objekt(season: string, member: string, collectionNo: string): InventoryObjekt {
  return {
    tokenId: nextTokenId++,
    slug: `${season}-${member}-${collectionNo}`.toLowerCase(),
    artist: "artms",
    member,
    members: [member],
    collectionNo,
    season,
    class: collectionNo.startsWith("1") ? "First" : "Double",
    onOffline: collectionNo.endsWith("Z") ? "online" : "offline",
    version: "original",
  };
}

function range(count: number, filter: Partial<RangeFilter>): TradeWant {
  return {
    kind: "range",
    count,
    version: null,
    ranges: [
      {
        artist: [],
        member: [],
        collectionNo: [],
        season: [],
        class: [],
        on_offline: [],
        ...filter,
      },
    ],
  };
}

function exact(count: number, slug: string, version: ObjektVersion | null = null): TradeWant {
  return { kind: "exact", count, version, slug };
}

function choice(count: number, slugs: string[]): TradeWant {
  return { kind: "choice", count, options: slugs.map((slug) => ({ slug, version: null })) };
}

describe("fitsWant", () => {
  const copy = objekt("Atom01", "JinSoul", "316Z");
  test.each([
    // the version the row takes, the copy's, and whether it fits
    [null, "original", true],
    [null, "reprint", true],
    ["reprint", "reprint", true],
    ["reprint", "original", false],
    ["original", "original", true],
    ["original", "reprint", false],
    // a new mint nobody has judged yet could be either
    [null, null, true],
    ["reprint", null, false],
    ["original", null, false],
  ] as const)("a row taking %p and a copy that is %p: %p", (takes, version, fits) => {
    expect(fitsWant(exact(1, copy.slug, takes), { ...copy, version })).toBe(fits);
  });

  test("an any of row takes each of its collections in that one's version", () => {
    const other = objekt("Atom02", "Choerry", "101Z");
    const want: TradeWant = {
      kind: "choice",
      count: 1,
      options: [
        { slug: copy.slug, version: "reprint" },
        { slug: other.slug, version: null },
      ],
    };
    expect(fitsWant(want, { ...copy, version: "reprint" })).toBe(true);
    expect(fitsWant(want, copy)).toBe(false);
    expect(fitsWant(want, other)).toBe(true);
  });
});

describe("allocate", () => {
  test("a row taking either version leaves the only original to a row that needs it", () => {
    const original = objekt("Atom01", "JinSoul", "316Z");
    const reprint = { ...original, tokenId: nextTokenId++, version: "reprint" as const };
    const wants = [exact(1, original.slug), exact(1, original.slug, "original")];

    expect(allocate(wants, [original, reprint])).toEqual([
      { tokenIds: [reprint.tokenId], missing: 0 },
      { tokenIds: [original.tokenId], missing: 0 },
    ]);
  });

  test("a choice row takes any mix of its collections, copies included", () => {
    const heejin = objekt("Atom01", "HeeJin", "101Z");
    const heejinAgain = objekt("Atom01", "HeeJin", "101Z");
    const kimlip = objekt("Atom01", "KimLip", "101Z");
    const haseul = objekt("Atom01", "HaSeul", "101Z");
    const wants = [choice(3, ["atom01-heejin-101z", "atom01-kimlip-101z"])];

    expect(allocate(wants, [heejin, haseul, kimlip, heejinAgain])).toEqual([
      {
        tokenIds: [heejin.tokenId, kimlip.tokenId, heejinAgain.tokenId],
        missing: 0,
      },
    ]);
  });

  test("moves tokens between a range and a choice row to cover both", () => {
    /**
     * Both rows have two candidates, so the choice row goes first and takes
     * HeeJin, which the range needs beside KimLip.
     */
    const heejin = objekt("Atom01", "HeeJin", "101Z");
    const haseul = objekt("Atom01", "HaSeul", "101Z");
    const kimlip = objekt("Atom01", "KimLip", "101Z");
    const wants = [
      choice(1, ["atom01-heejin-101z", "atom01-haseul-101z"]),
      range(2, { member: ["HeeJin", "KimLip"] }),
    ];

    expect(allocate(wants, [heejin, haseul, kimlip])).toEqual([
      { tokenIds: [haseul.tokenId], missing: 0 },
      { tokenIds: [heejin.tokenId, kimlip.tokenId], missing: 0 },
    ]);
  });
});

describe("rows of a listing that closes", () => {
  const heejin = "atom01-heejin-101z";
  const kimlip = "atom01-kimlip-101z";
  const haseul = "atom01-haseul-101z";
  const copies = () => ({
    heejin: objekt("Atom01", "HeeJin", "101Z"),
    again: objekt("Atom01", "HeeJin", "101Z"),
    kimlip: objekt("Atom01", "KimLip", "101Z"),
  });

  test("a choice row takes one of each collection it wasn't given", () => {
    const held = copies();
    const want = { ...choice(3, [heejin, kimlip, haseul]) };

    expect(
      allocate(
        [{ ...want, left: { count: 3, given: [] } }],
        [held.heejin, held.again, held.kimlip],
      ),
    ).toEqual([{ tokenIds: [held.heejin.tokenId, held.kimlip.tokenId], missing: 1 }]);
    expect(
      allocate([{ ...want, left: { count: 2, given: [kimlip] } }], [held.heejin, held.kimlip]),
    ).toEqual([{ tokenIds: [held.heejin.tokenId], missing: 2 }]);
  });

  test("a choice row gives a copy up for another of the same collection", () => {
    const held = copies();
    /**
     * The first choice row takes the first HeeJin, then the second row, with KimLip gone to the
     * exact row, can only take a HeeJin too.
     */
    const left = { count: 1, given: [] };
    expect(
      allocate(
        [
          { ...choice(1, [heejin, haseul]), left },
          { ...choice(1, [heejin, kimlip]), left },
          exact(1, kimlip),
        ],
        [held.heejin, held.kimlip, held.again],
      ).map(({ missing }) => missing),
    ).toEqual([0, 0, 0]);
  });

  test("no chain of moves leaves two copies in a choice row", () => {
    const held = copies();
    const tokens = [held.kimlip, objekt("Atom01", "HaSeul", "101Z"), held.heejin, held.again];
    // both rows need a HeeJin, so each takes one of the others beside it
    const row = { ...choice(2, [heejin, kimlip, haseul]), left: { count: 2, given: [] } };
    const slugs = allocate([row, row], tokens).map(({ tokenIds }) =>
      tokens.flatMap((token) => (tokenIds.includes(token.tokenId) ? [token.slug] : [])),
    );
    expect(slugs.map((given) => new Set(given).size)).toEqual([2, 2]);
  });

  test("a claim takes no more units than the row with the least left covers", () => {
    const inventory = Array.from({ length: 6 }, () => objekt("Atom01", "HeeJin", "101Z"));
    const left = { count: 5, given: [] };
    expect(
      allocateUnits([{ ...exact(2, heejin), left }], inventory, {
        kind: "pool",
        free: 9,
        unitSize: 1,
      }).units,
    ).toBe(2);
  });
});

describe("listingUnitsLeft", () => {
  const needing = (count: number, left: number) => [
    { ...exact(count, "atom01-heejin-101z"), left: { count: left, given: [] } },
  ];

  test.each([
    ["takes what the option given still needs", [needing(1, 1), needing(2, 4)], 1, 2],
    ["takes nothing once trades bring all of another option", [needing(1, 1), needing(2, 0)], 0, 0],
    [
      "takes nothing once an option needs less than a trade gives",
      [needing(1, 1), needing(2, 1)],
      0,
      0,
    ],
    ["takes a payment alone without end", [needing(1, 1), []], 1, Infinity],
  ] satisfies [string, TradeWant[][], number, number][])("%s", (_, options, option, expected) => {
    expect(listingUnitsLeft(options, option)).toBe(expected);
  });
});

describe("creditTokens", () => {
  const heejin = () => objekt("Atom01", "HeeJin", "101Z");
  const heejins = exact(1, "atom01-heejin-101z");

  test("credits a trade's own option before another that takes as much", () => {
    const token = heejin();
    const options = [[range(1, { member: ["HeeJin"] })], [heejins]];
    expect(creditTokens(options, [{ option: 1, tokens: [token] }])).toEqual([
      { tokenId: token.tokenId, option: 1, row: 0 },
    ]);
  });

  test("finds the rows again after an edit moved the option", () => {
    const tokens = [heejin(), heejin()];
    const options = [[exact(1, "atom01-kimlip-101z")], [heejins]];
    expect(creditTokens(options, [{ option: 0, tokens }])).toEqual(
      tokens.map(({ tokenId }) => ({ tokenId, option: 1, row: 0 })),
    );
  });

  test("credits a row that takes each collection once with one copy, across trades", () => {
    const [first, copy, other] = [heejin(), heejin(), heejin()];
    const anyOf = choice(1, ["atom01-heejin-101z", "atom01-kimlip-101z"]);
    expect(
      creditTokens(
        [[{ ...anyOf, left: { count: 2, given: [] } }]],
        [
          { option: 0, tokens: [first, copy] },
          { option: 0, tokens: [other] },
        ],
      ),
    ).toEqual([{ tokenId: first.tokenId, option: 0, row: 0 }]);
  });

  test("credits only the whole units a trade fills, every row of them", () => {
    const kimlip = () => objekt("Atom01", "KimLip", "101Z");
    const [first, second, other, another] = [heejin(), heejin(), kimlip(), kimlip()];
    const both = (heejins: number) => [
      [exact(heejins, "atom01-heejin-101z"), exact(1, "atom01-kimlip-101z")],
    ];
    const credited = (options: TradeWant[][], tokens: InventoryObjekt[]) =>
      creditTokens(options, [{ option: 0, tokens }]).map(({ tokenId, row }) => [tokenId, row]);

    // a row was added, or a row takes more in each trade
    expect(credited(both(1), [first])).toEqual([]);
    expect(credited(both(2), [first, other])).toEqual([]);
    // the second HeeJin has no KimLip beside it
    expect(credited(both(1), [first, second, other])).toEqual([
      [first.tokenId, 0],
      [other.tokenId, 1],
    ]);
    expect(credited(both(1), [first, second, other, another])).toEqual([
      [first.tokenId, 0],
      [second.tokenId, 0],
      [other.tokenId, 1],
      [another.tokenId, 1],
    ]);
  });

  test("credits nothing once an edit dropped what the trade brings", () => {
    expect(
      creditTokens([[exact(1, "atom01-kimlip-101z")], []], [{ option: 0, tokens: [heejin()] }]),
    ).toEqual([]);
  });
});

describe("allocateUnits", () => {
  const firsts = (count: number) =>
    Array.from({ length: count }, () => objekt("Atom01", "HaSeul", "101Z"));
  const wants = [range(1, { member: ["HaSeul"] })];

  test("takes as many units as the inventory fills", () => {
    const inventory = firsts(3);
    expect(allocateUnits(wants, inventory, { kind: "pool", free: 8, unitSize: 1 })).toEqual({
      units: 3,
      allocation: [{ tokenIds: inventory.map((o) => o.tokenId), missing: 0 }],
    });
  });

  test("stops at the per-row cap on the scaled row", () => {
    const inventory = firsts(MAX_PER_ROW + 2);
    expect(
      allocateUnits([range(2, { member: ["HaSeul"] })], inventory, {
        kind: "pool",
        free: 20,
        unitSize: 1,
      }).units,
    ).toBe(Math.floor(MAX_PER_ROW / 2));
  });

  test("stops at the total cap across rows", () => {
    const inventory = [
      ...firsts(MAX_TOTAL_WANTED),
      ...Array.from({ length: MAX_TOTAL_WANTED }, () => objekt("Atom01", "HeeJin", "101Z")),
    ];
    const both = [range(1, { member: ["HaSeul"] }), exact(1, "atom01-heejin-101z")];
    expect(allocateUnits(both, inventory, { kind: "pool", free: 20, unitSize: 1 }).units).toBe(
      MAX_TOTAL_WANTED / 2,
    );
  });

  test("is 0 with one unit's shortfall when nothing fills", () => {
    const heejin = objekt("Atom01", "HeeJin", "101Z");
    expect(
      allocateUnits([exact(2, "atom01-heejin-101z")], [heejin], {
        kind: "pool",
        free: 4,
        unitSize: 1,
      }),
    ).toEqual({
      units: 0,
      allocation: [{ tokenIds: [heejin.tokenId], missing: 1 }],
    });
  });

  test("is 0 when the free pool can't make a unit", () => {
    expect(allocateUnits(wants, firsts(2), { kind: "pool", free: 1, unitSize: 2 })).toMatchObject({
      units: 0,
    });
  });
});

describe("allocateUnits on a buy listing", () => {
  const haseuls = (count: number) =>
    Array.from({ length: count }, () => objekt("Atom01", "HaSeul", "101Z"));
  const wants = [range(1, { member: ["HaSeul"] })];

  test("stops at the units the listing has left", () => {
    expect(allocateUnits(wants, haseuls(5), { kind: "buy", maxUnits: 3, taken: 1 }).units).toBe(2);
  });

  test("takes several units in one claim when the inventory fills them", () => {
    expect(allocateUnits(wants, haseuls(2), { kind: "buy", maxUnits: 3, taken: 0 }).units).toBe(2);
  });

  test("is 0 once its trades hold every unit", () => {
    expect(allocateUnits(wants, haseuls(5), { kind: "buy", maxUnits: 3, taken: 3 })).toMatchObject({
      units: 0,
    });
  });
});

describe("unitsLeft", () => {
  test.each([
    ["a pool's free objekts in whole units", { kind: "pool", unitSize: 2, free: 5 }, 2],
    ["a buy listing's units no trade holds", { kind: "buy", maxUnits: 3, taken: 2 }, 1],
    ["none at the cap", { kind: "buy", maxUnits: 3, taken: 3 }, 0],
    ["none past it, after an edit lowered it", { kind: "buy", maxUnits: 2, taken: 3 }, 0],
  ] satisfies [string, Parameters<typeof unitsLeft>[0], number][])("%s", (_, room, expected) => {
    expect(unitsLeft(room)).toBe(expected);
  });
});

describe("offerUnits", () => {
  test("a pool listing's offer takes its picks in units", () => {
    expect(offerUnits({ picks: [1, 2, 3, 4], units: null }, { kind: "pool", unitSize: 2 })).toBe(2);
  });

  test("a buy listing's offer takes the units it recorded and picks nothing", () => {
    const buy = { kind: "buy", maxUnits: 3 } satisfies ListingUnits;
    expect(offerUnits({ picks: [], units: 2 }, buy)).toBe(2);
    expect(offerUnits({ picks: [1], units: 2 }, buy)).toBeNull();
    expect(offerUnits({ picks: [], units: null }, buy)).toBeNull();
  });
});

describe("unitsOf", () => {
  test.each([
    ["several units", 6, 2, 3],
    ["a count between units", 5, 2, null],
    ["a sale's one objekt", 1, 1, 1],
  ] satisfies [string, number, number, number | null][])("%s", (_, picked, unitSize, expected) => {
    expect(unitsOf(picked, unitSize)).toBe(expected);
  });
});

describe("fillsExactly", () => {
  const kimlip = "atom01-kimlip-101z";
  const kimlips = (count: number) =>
    Array.from({ length: count }, () => objekt("Atom01", "KimLip", "101Z"));

  test("a token too many doesn't", () => {
    expect(fillsExactly([exact(2, kimlip)], kimlips(3))).toBe(false);
  });

  test("a sale's want rows are filled only by no tokens", () => {
    expect(fillsExactly([], [])).toBe(true);
    expect(fillsExactly([], kimlips(1))).toBe(false);
  });

  test("tokens that leave a row unfilled don't", () => {
    const wants = [
      range(1, { member: ["HeeJin", "KimLip"] }),
      choice(1, ["atom01-heejin-101z", "atom01-haseul-101z"]),
    ];
    expect(fillsExactly(wants, kimlips(2))).toBe(false);
  });
});

describe("listingOfferRefusal", () => {
  const kimlip = "atom01-kimlip-101z";
  const found = (token: InventoryObjekt): OfferedToken => ({
    kind: "found",
    ...token,
  });
  const kimlips = (count: number) =>
    Array.from({ length: count }, () => found(objekt("Atom01", "KimLip", "101Z")));
  // a listing of four pool objekts in units of two, for two KimLip 101Z a unit
  const listing = {
    pool: new Set([101, 102, 103, 104]),
    units: { kind: "pool", unitSize: 2 } satisfies ListingUnits,
    wants: [exact(2, kimlip)],
    payment: null,
  };

  test("several units fit with every row scaled to them", () => {
    expect(
      listingOfferRefusal(
        {
          picks: [101, 102, 103, 104],
          units: null,
          given: kimlips(4),
          payment: null,
        },
        listing,
      ),
    ).toBeNull();
    expect(
      listingOfferRefusal(
        {
          picks: [101, 102, 103, 104],
          units: null,
          given: kimlips(2),
          payment: null,
        },
        listing,
      ),
    ).toEqual({ reason: "terms_changed" });
  });

  test("picks that are no longer whole units change the terms", () => {
    expect(
      listingOfferRefusal(
        { picks: [101, 102], units: null, given: kimlips(2), payment: null },
        { ...listing, units: { kind: "pool", unitSize: 3 } },
      ),
    ).toEqual({ reason: "terms_changed" });
  });

  test("a token the indexer doesn't know is named, not read as the terms", () => {
    expect(
      listingOfferRefusal(
        {
          picks: [101, 102],
          units: null,
          given: [...kimlips(1), { kind: "missing", tokenId: 9001 }],
          payment: null,
        },
        listing,
      ),
    ).toEqual({ reason: "token_missing", tokenId: 9001 });
  });

  test("the terms are judged before the claimer's tokens", () => {
    expect(
      listingOfferRefusal(
        {
          picks: [101, 105],
          units: null,
          given: [{ kind: "missing", tokenId: 9001 }],
          payment: null,
        },
        listing,
      ),
    ).toEqual({ reason: "terms_changed" });
  });
});

describe("payment-only offers", () => {
  // a sale of two pool objekts one at a time, for a payment and no objekts
  const sale = (payment: ListingPayment) => ({
    pool: new Set([101, 102]),
    units: { kind: "pool", unitSize: 1 } satisfies ListingUnits,
    wants: [],
    payment,
  });
  const offer = (picks: number[], amount: number) => ({
    picks,
    units: null,
    given: [],
    payment: { sender: "to", amount, currency: "USD" } satisfies TradePayment,
  });

  test.each([
    ["any amount on a listing open to offers", "price_or_offer", 250, null],
    ["any amount on a listing that only takes offers", "offer_only", 250, null],
    ["the asking price at a fixed price", "price_only", 300, null],
    ["another amount at a fixed price", "price_only", 250, { reason: "terms_changed" }],
  ] satisfies [string, ListingPayment["mode"], number, { reason: "terms_changed" } | null][])(
    "%s",
    (_, mode, amount, expected) => {
      const payment: ListingPayment =
        mode === "offer_only"
          ? { side: "to", currency: "USD", methods: ["wise"], mode, amount: null }
          : { side: "to", currency: "USD", methods: ["wise"], mode, amount: 300 };
      expect(listingOfferRefusal(offer([101], amount), sale(payment))).toEqual(expected);
    },
  );

  test("a fixed price is judged for every unit the offer takes", () => {
    const payment: ListingPayment = {
      side: "to",
      currency: "USD",
      methods: ["wise"],
      mode: "price_only",
      amount: 300,
    };
    expect(listingOfferRefusal(offer([101, 102], 600), sale(payment))).toBe(null);
    expect(listingOfferRefusal(offer([101, 102], 300), sale(payment))).toEqual({
      reason: "terms_changed",
    });
  });

  test("a payment the listing no longer has, or one it gained, changes the terms", () => {
    const payment: ListingPayment = {
      side: "to",
      currency: "USD",
      methods: ["wise"],
      mode: "offer_only",
      amount: null,
    };
    expect(paymentFits(null, payment, 1)).toBe(false);
    expect(paymentFits({ sender: "to", amount: 250, currency: "USD" }, null, 1)).toBe(false);
    expect(paymentFits(null, null, 1)).toBe(true);
  });

  test("another side or currency changes the terms", () => {
    const payment: ListingPayment = {
      side: "to",
      currency: "USD",
      methods: ["wise"],
      mode: "price_or_offer",
      amount: 300,
    };
    expect(paymentFits({ sender: "from", amount: 250, currency: "USD" }, payment, 1)).toBe(false);
    expect(paymentFits({ sender: "to", amount: 250, currency: "KRW" }, payment, 1)).toBe(false);
  });
});

describe("offers on a buy listing", () => {
  const kimlip = "atom01-kimlip-101z";
  const kimlips = (count: number) =>
    Array.from({ length: count }, (): OfferedToken => ({
      kind: "found",
      ...objekt("Atom01", "KimLip", "101Z"),
    }));
  // $3 for each KimLip 101Z, up to three
  const listing = {
    pool: new Set<number>(),
    units: { kind: "buy", maxUnits: 3 } satisfies ListingUnits,
    wants: [exact(1, kimlip)],
    payment: {
      side: "from",
      currency: "USD",
      methods: ["wise"],
      mode: "price_only",
      amount: 300,
    } satisfies ListingPayment,
  };
  const payment = (amount: number): TradePayment => ({
    sender: "from",
    amount,
    currency: "USD",
  });

  test("two units fit at the price for both", () => {
    expect(
      listingOfferRefusal(
        { picks: [], units: 2, given: kimlips(2), payment: payment(600) },
        listing,
      ),
    ).toBeNull();
  });

  test("a payment for another number of units changes the terms", () => {
    expect(
      listingOfferRefusal(
        { picks: [], units: 2, given: kimlips(2), payment: payment(300) },
        listing,
      ),
    ).toEqual({ reason: "terms_changed" });
  });

  test("tokens for another number of units change the terms", () => {
    expect(
      listingOfferRefusal(
        { picks: [], units: 2, given: kimlips(1), payment: payment(600) },
        listing,
      ),
    ).toEqual({ reason: "terms_changed" });
  });
});
