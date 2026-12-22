import type { TradeWant } from "@apollo/trades/allocate";
import type { TokenFlags } from "@apollo/trades/holdings";
import type { TradeParts } from "@apollo/trades/lifecycle";
import type { ListingPayment } from "@apollo/trades/payment";
import type { ObjektAttributes } from "@apollo/trades/range";
import { describe, expect, test } from "bun:test";
import {
  type Candidate,
  candidatePanel,
  type ChoiceGiven,
  claimerStanding,
  counterDiff,
  type EndedOffer,
  endedOffer,
  hasRatio,
  type ListingFeedItem,
  type ListingItem,
  type ListingOfferSummary,
  type ListingOption,
  listingOptions,
  type ListingSize,
  listingSize,
  listingStop,
  type ListingTrade,
  type OfferRefusal,
  offerRefusal,
  offerRefusalError,
  type OfferTerms,
  type PoolAvailability,
  poolAvailability,
  poolStanding,
  posterOffers,
  posterTabCounts,
  refusedOfferToken,
  shownPosterTab,
  stillWanted,
  storedOfferTerms,
  takenPick,
  toggleOffered,
  type WantGoal,
  wantMet,
} from "../src/lib/universal/trade-listings";
import type { TradeParty } from "../src/lib/universal/trades";

const poster = "0x00000000000000000000000000000000000000aa";
const claimer = "0x00000000000000000000000000000000000000bb";
const noFlags: TokenFlags = { locked: new Set(), live: new Set() };

// a slug ends with its collection number, lowercased
const attributes = (slug: string): ObjektAttributes => ({
  slug,
  artist: "artms",
  member: "HeeJin",
  members: ["HeeJin"],
  collectionNo: slug.slice(slug.lastIndexOf("-") + 1).toUpperCase(),
  season: "Atom02",
  class: "First",
  onOffline: "online",
});

const held = (tokenId: number, owner: string, slug = "atom02-heejin-101z") => ({
  kind: "found" as const,
  tokenId,
  owner,
  transferable: true,
  attributes: attributes(slug),
});

describe("pool availability", () => {
  const judge = (
    item: { tokenId: number; leftAt: Date | null },
    state: ReturnType<typeof held> | undefined,
    flags = noFlags,
  ) => poolAvailability(item, state, poster, flags).kind;

  test("a row that left the pool is traded, whatever the token does now", () => {
    expect(
      poolAvailability(
        { tokenId: 1, leftAt: new Date(5) },
        held(1, poster),
        poster,
        noFlags,
      ),
    ).toEqual({ kind: "traded", at: new Date(5) });
  });

  test("a token the poster can give is free", () => {
    expect(judge({ tokenId: 1, leftAt: null }, held(1, poster))).toBe("free");
  });

  test("a live token is in a trade even once it has moved on its way", () => {
    expect(
      judge({ tokenId: 1, leftAt: null }, held(1, claimer), {
        locked: new Set(),
        live: new Set([1]),
      }),
    ).toBe("in_trade");
  });

  test("a token the poster can't give is blocked with why", () => {
    const blocked = (
      state: ReturnType<typeof held> | undefined,
      flags = noFlags,
    ) => poolAvailability({ tokenId: 1, leftAt: null }, state, poster, flags);
    expect(blocked(held(1, claimer))).toEqual({
      kind: "blocked",
      reason: "moved",
    });
    expect(blocked(undefined)).toEqual({ kind: "blocked", reason: "moved" });
    expect(
      blocked(held(1, poster), { locked: new Set([1]), live: new Set() }),
    ).toEqual({ kind: "blocked", reason: "locked" });
  });
});

describe("picking from the pool", () => {
  test("a tap takes a pick out, adds one while there's room, or swaps out the earliest", () => {
    expect(toggleOffered([3, 5], 5, 2)).toEqual([3]);
    expect(toggleOffered([3], 6, 2)).toEqual([3, 6]);
    expect(toggleOffered([3, 6], 8, 2)).toEqual([6, 8]);
  });

  test("an offer's pick is taken once another trade holds it or it left the pool", () => {
    const item = (
      tokenId: number,
      availability: PoolAvailability,
    ): Pick<ListingItem, "tokenId" | "availability"> => ({
      tokenId,
      availability,
    });
    const listing = {
      items: [
        item(1, { kind: "free" }),
        item(2, { kind: "in_trade" }),
        item(3, { kind: "traded", at: new Date(0) }),
        item(4, { kind: "blocked", reason: "locked" }),
      ],
    };
    const picks = (...tokenIds: number[]) =>
      tokenIds.map((tokenId) => ({ tokenId }));

    expect(takenPick(picks(1, 4), listing)).toBeNull();
    expect(takenPick(picks(1, 2), listing)).toEqual({ tokenId: 2 });
    expect(takenPick(picks(3, 2), listing)).toEqual({ tokenId: 3 });
  });
});

describe("whether an offer on a listing can be accepted", () => {
  const wants: TradeWant[] = [
    { kind: "exact", count: 1, slug: "atom02-kimlip-101z" },
  ];
  const now = new Date("2026-10-26T00:00:00Z");
  const states = new Map([
    [1, held(1, poster, "atom02-heejin-101z")],
    [2, held(2, poster, "atom02-heejin-102z")],
    [10, held(10, claimer, "atom02-kimlip-101z")],
  ]);
  type Judged = Parameters<typeof offerRefusal>;
  type Overrides = {
    offer?: Partial<Judged[1]>;
    listing?: Partial<Judged[2]>;
    side?: Partial<Judged[3]>;
    tokens?: Partial<Judged[4]>;
  };
  const judge = <TSide extends "from" | "to">(
    accepter: TSide,
    { offer = {}, listing = {}, side = {}, tokens = {} }: Overrides,
  ) =>
    offerRefusal(
      accepter,
      {
        expiresAt: new Date("2026-10-27T00:00:00Z"),
        option: 0,
        picks: [1],
        units: null,
        given: [10],
        payment: null,
        ...offer,
      },
      {
        fromAddress: poster,
        pool: new Set([1, 2]),
        units: { kind: "pool", unitSize: 1 },
        options: [{ wants, payment: null }],
        posterRefusal: null,
        ...listing,
      },
      { address: claimer, refusal: null, ...side },
      { states, poster: noFlags, claimer: noFlags, ...tokens },
      now,
    );
  // the poster accepting a claimer's offer, as most of the rules here are judged
  const posterJudge = (overrides: Overrides) => judge("from", overrides);

  test("an offer that still fits can be accepted", () => {
    expect(posterJudge({})).toBeNull();
  });

  // $3 for each KimLip 101Z, up to three
  const buyPayment: ListingPayment = {
    side: "from",
    currency: "USD",
    methods: ["wise"],
    mode: "price_only",
    amount: 300,
  };
  const buyOffer = {
    picks: [],
    units: 1,
    payment: { sender: "from", amount: 300, currency: "USD" },
  } satisfies Partial<Judged[1]>;
  const buyListing = (taken: number) =>
    ({
      pool: new Set<number>(),
      units: { kind: "buy", maxUnits: 3, taken },
      options: [{ wants, payment: buyPayment }],
    }) satisfies Partial<Judged[2]>;

  describe("on a buy listing", () => {
    test("fits while the listing has its units left", () => {
      expect(
        posterJudge({ offer: buyOffer, listing: buyListing(2) }),
      ).toBeNull();
    });

    test("is refused once other trades hold the units it takes", () => {
      expect(posterJudge({ offer: buyOffer, listing: buyListing(3) })).toEqual({
        accepter: "from",
        code: "listing_full",
      });
      expect(
        posterJudge({
          offer: {
            ...buyOffer,
            units: 2,
            given: [10, 11],
            payment: { sender: "from", amount: 600, currency: "USD" },
          },
          tokens: {
            states: new Map([
              ...states,
              [11, held(11, claimer, "atom02-kimlip-101z")],
            ]),
          },
          listing: buyListing(2),
        }),
      ).toEqual({ accepter: "from", code: "listing_full" });
    });
  });

  test("is refused once other trades bring all the poster still needs", () => {
    const needs = (left: TradeWant["left"]) =>
      posterJudge({
        listing: {
          options: [
            { wants: wants.map((want) => ({ ...want, left })), payment: null },
          ],
        },
      });
    expect(needs({ count: 1, given: [] })).toBeNull();
    expect(needs({ count: 0, given: [] })).toEqual({
      accepter: "from",
      code: "listing_full",
    });
  });

  test("is refused once another trade gave its collection to an any of row", () => {
    const slugs = ["atom02-kimlip-101z", "atom02-kimlip-102z"];
    expect(
      posterJudge({
        listing: {
          options: [
            {
              wants: [
                {
                  kind: "choice",
                  count: 1,
                  slugs,
                  left: { count: 1, given: slugs.slice(0, 1) },
                },
              ],
              payment: null,
            },
          ],
        },
      }),
    ).toEqual({ accepter: "from", code: "listing_full" });
  });

  /**
   * Each check in $acceptOffer's order, with what the poster accepting hears
   * ($acceptOffer's codes) and what the claimer accepting hears
   * ($claimListing's). Each side's own objekt is named with why, the other
   * party's without.
   */
  test.each([
    [
      "an expired offer",
      { offer: { expiresAt: now } },
      { accepter: "from", code: "offer_expired" },
      { accepter: "to", code: "offer_expired" },
    ],
    [
      "terms the listing no longer has",
      { listing: { pool: new Set([2]) } },
      { accepter: "from", code: "listing_updated" },
      { accepter: "to", code: "listing_updated" },
    ],
    [
      "a claimer's objekt the indexer doesn't know",
      { offer: { given: [12] } },
      { accepter: "from", code: "offer_unavailable", tokenId: 12 },
      {
        accepter: "to",
        code: "claim_token_unavailable",
        tokenId: 12,
        reason: "not_owned",
      },
    ],
    [
      "the poster's account",
      { listing: { posterRefusal: "cosmo_not_held" } },
      { accepter: "from", code: "cosmo_not_held" },
      { accepter: "to", code: "listing_unavailable" },
    ],
    [
      "a buy listing's units used up",
      { offer: buyOffer, listing: buyListing(3) },
      { accepter: "from", code: "listing_full" },
      { accepter: "to", code: "listing_full" },
    ],
    [
      "a pool pick live in another trade",
      { tokens: { poster: { locked: new Set(), live: new Set([1]) } } },
      { accepter: "from", code: "listing_pick_unavailable", tokenId: 1 },
      { accepter: "to", code: "listing_pick_unavailable", tokenId: 1 },
    ],
    [
      "a pool pick the poster locked, named to the claimer without why",
      { tokens: { poster: { locked: new Set([1]), live: new Set() } } },
      {
        accepter: "from",
        code: "claim_token_unavailable",
        tokenId: 1,
        reason: "locked",
      },
      { accepter: "to", code: "listing_pick_unavailable", tokenId: 1 },
    ],
    [
      "the claimer's ban, kept from the poster",
      { side: { refusal: "forbidden" } },
      { accepter: "from", code: "offer_unavailable", tokenId: null },
      { accepter: "to", code: "forbidden" },
    ],
    [
      "a claimer's objekt live elsewhere, named to the poster without why",
      { tokens: { claimer: { locked: new Set(), live: new Set([10]) } } },
      { accepter: "from", code: "offer_unavailable", tokenId: 10 },
      {
        accepter: "to",
        code: "claim_token_unavailable",
        tokenId: 10,
        reason: "live",
      },
    ],
  ] satisfies [string, Overrides, OfferRefusal<"from">, OfferRefusal<"to">][])(
    "%s",
    (_, overrides, byPoster, byClaimer) => {
      expect(judge("from", overrides)).toEqual(byPoster);
      expect(judge("to", overrides)).toEqual(byClaimer);
    },
  );

  test("the first failing check wins, in $acceptOffer's order", () => {
    expect(
      posterJudge({
        offer: { expiresAt: now },
        listing: { posterRefusal: "cosmo_not_linked" },
        side: { refusal: "cosmo_not_linked" },
      }),
    ).toEqual({ accepter: "from", code: "offer_expired" });
    expect(
      posterJudge({
        listing: { posterRefusal: "cosmo_not_linked" },
        side: { refusal: "cosmo_not_linked" },
      }),
    ).toEqual({ accepter: "from", code: "cosmo_not_linked" });
    // a pick moved and live elsewhere is named for the move first
    expect(
      posterJudge({
        offer: { picks: [2] },
        tokens: {
          states: new Map([...states, [2, held(2, claimer)]]),
          poster: { locked: new Set(), live: new Set([2]) },
        },
      }),
    ).toEqual({
      accepter: "from",
      code: "claim_token_unavailable",
      tokenId: 2,
      reason: "not_owned",
    });
  });

  const sale = {
    wants: [],
    payment: {
      side: "to",
      currency: "USD",
      methods: ["wise"],
      mode: "price_or_offer",
      amount: 300,
    },
  } satisfies Judged[2]["options"][number];
  const offered = (amount: number, currency = "USD") =>
    ({
      given: [],
      payment: { sender: "to", amount, currency },
    }) satisfies Partial<Judged[1]>;
  const updated = {
    accepter: "from",
    code: "listing_updated",
  } satisfies OfferRefusal<"from">;

  test("a sale's offer gives no objekts and is judged on its amount", () => {
    const listing = { options: [sale] };
    expect(posterJudge({ offer: offered(250), listing })).toBeNull();
    expect(posterJudge({ offer: offered(250, "KRW"), listing })).toEqual(
      updated,
    );
    expect(
      posterJudge({
        offer: offered(250),
        listing: {
          options: [
            { ...sale, payment: { ...sale.payment, mode: "price_only" } },
          ],
        },
      }),
    ).toEqual(updated);
    expect(posterJudge({ offer: { given: [] }, listing })).toEqual(updated);
  });

  test("an offer is judged against the option it gives", () => {
    // "the objekt or $3": the offer of $2.50 gives the payment option
    const listing = { options: [{ wants, payment: null }, sale] };
    expect(
      posterJudge({ offer: { ...offered(250), option: 1 }, listing }),
    ).toBeNull();
    // the same offer read against the objekt option no longer fits
    expect(
      posterJudge({ offer: { ...offered(250), option: 0 }, listing }),
    ).toEqual(updated);
    expect(posterJudge({ offer: { option: 1 }, listing })).toEqual(updated);
  });

  test("an option an edit removed changes the offer's terms", () => {
    expect(posterJudge({ offer: { option: 1 } })).toEqual(updated);
    // expiry is still judged first
    expect(posterJudge({ offer: { option: 2, expiresAt: now } })).toEqual({
      accepter: "from",
      code: "offer_expired",
    });
  });
});

describe("the error a refused accept throws", () => {
  const thrown = (refusal: OfferRefusal) => {
    const error = offerRefusalError(refusal);
    return { code: error.message, data: error.data };
  };

  test("a refusal naming nothing carries no data", () => {
    expect(
      thrown({ accepter: "from", code: "offer_unavailable", tokenId: null }),
    ).toEqual({ code: "offer_unavailable", data: undefined });
  });

  test("the claimer's token is named without why", () => {
    expect(
      thrown({ accepter: "from", code: "offer_unavailable", tokenId: 10 }),
    ).toEqual({ code: "offer_unavailable", data: { tokenId: 10 } });
  });

  test("the poster's pick is named, with why unless it's live elsewhere", () => {
    expect(
      thrown({
        accepter: "from",
        code: "listing_pick_unavailable",
        tokenId: 1,
      }),
    ).toEqual({ code: "listing_pick_unavailable", data: { tokenId: 1 } });
    expect(
      thrown({
        accepter: "from",
        code: "claim_token_unavailable",
        tokenId: 1,
        reason: "untransferable",
      }),
    ).toEqual({
      code: "claim_token_unavailable",
      data: { tokenId: 1, reason: "untransferable" },
    });
  });
});

describe("what a counter changes", () => {
  const offer: OfferTerms = {
    units: 2,
    picks: [1, 2],
    given: [10, 11],
    amount: null,
  };

  test("the same terms change nothing, whatever order the objekts come in", () => {
    expect(counterDiff(offer, offer)).toBeNull();
    expect(
      counterDiff(offer, { ...offer, picks: [2, 1], given: [11, 10] }),
    ).toBeNull();
  });

  test("a swapped objekt is added and removed on its side alone", () => {
    expect(counterDiff(offer, { ...offer, given: [12, 10] })).toEqual({
      picks: null,
      given: { added: [12], removed: [11] },
      units: null,
      amount: null,
    });
  });

  test("units alone", () => {
    expect(counterDiff(offer, { ...offer, units: 3 })).toEqual({
      picks: null,
      given: null,
      units: { before: 2, after: 3 },
      amount: null,
    });
  });

  test("the amount alone", () => {
    const priced = { ...offer, amount: 300 };
    expect(counterDiff(priced, { ...priced, amount: 250 })).toEqual({
      picks: null,
      given: null,
      units: null,
      amount: { before: 300, after: 250 },
    });
  });

  test("objekts, units and amount together", () => {
    expect(
      counterDiff(
        { ...offer, amount: 300 },
        { units: 3, picks: [1, 2, 3], given: [10, 11, 12], amount: 250 },
      ),
    ).toEqual({
      picks: { added: [3], removed: [] },
      given: { added: [12], removed: [] },
      units: { before: 2, after: 3 },
      amount: { before: 300, after: 250 },
    });
  });
});

const candidate = (overrides: Partial<Candidate> = {}): Candidate => ({
  role: "candidate",
  address: "0x000000000000000000000000000000000000aaaa",
  options: [{ units: 1, rows: [{ owned: 1, missing: 0 }] }],
  ownAddress: false,
  endedOffer: null,
  ...overrides,
});

// 1x HeeJin 101Z in each trade
const heejin = (goal: WantGoal | null) => ({
  kind: "exact" as const,
  id: 1,
  count: 1,
  goal,
  objekt: attributes("atom02-heejin-101z"),
});

describe("what a listing still asks for", () => {
  const anyOf = (goal: WantGoal, ...given: ChoiceGiven[]) => ({
    kind: "choice" as const,
    id: 2,
    count: 1,
    goal,
    options: given.map((each, index) => ({
      ...attributes(`atom02-kimlip-10${index}z`),
      given: each,
    })),
  });

  test("drops the options and collections the poster has, not the ones on their way", () => {
    const has = {
      wants: [heejin({ needed: 1, received: 1, taken: 1 })],
      payment: null,
    };
    const waits = {
      wants: [heejin({ needed: 1, received: 0, taken: 1 })],
      payment: null,
    };
    const choice = anyOf(
      { needed: 3, received: 1, taken: 2 },
      "received",
      "in_trade",
      null,
    );
    const options: ListingOption[] = [
      has,
      waits,
      { wants: [choice], payment: null },
    ];
    expect(stillWanted(options)).toEqual([
      waits,
      {
        wants: [{ ...choice, options: choice.options.slice(1) }],
        payment: null,
      },
    ]);
  });

  test("a row that needs less than another trade gives is met", () => {
    const pair = (received: number) =>
      wantMet({ count: 2, goal: { needed: 4, received, taken: received } });
    expect(pair(2)).toBe(false);
    expect(pair(3)).toBe(true);
  });
});

describe("what stops every claim", () => {
  const pool = (...kinds: PoolAvailability[]) =>
    kinds.map((availability) => ({ availability }));
  const free: PoolAvailability = { kind: "free" };
  const busy: PoolAvailability = { kind: "in_trade" };
  const locked: PoolAvailability = { kind: "blocked", reason: "locked" };
  const unit = (unitSize: number): ListingSize => ({ kind: "pool", unitSize });
  // an option the listing takes for as long as its pool lasts
  const endless = [{ wants: [] }];
  const needing = (goal: WantGoal) => ({ wants: [heejin(goal)] });

  test("nothing while a trade's worth of the pool is free", () => {
    expect(listingStop(pool(free, busy), unit(1), endless, false)).toBeNull();
  });

  test("trades holding the rest of the pool make it busy, not blocked", () => {
    expect(listingStop(pool(free, busy, locked), unit(2), endless, false)).toBe(
      "busy",
    );
  });

  test("objekts the poster can't give, or their account, block it", () => {
    expect(listingStop(pool(free, locked), unit(2), endless, false)).toBe(
      "blocked",
    );
    expect(listingStop(pool(free, free), unit(1), endless, true)).toBe(
      "blocked",
    );
  });

  test("objekts that left the pool count for nothing", () => {
    expect(
      listingStop(
        pool(free, { kind: "traded", at: new Date(0) }),
        unit(2),
        endless,
        false,
      ),
    ).toBe("blocked");
  });

  test("trades bringing all the poster still needs make it busy", () => {
    const needs = needing({ needed: 2, received: 1, taken: 2 });
    expect(listingStop(pool(free), unit(1), [needs], false)).toBe("busy");
    expect(
      listingStop(pool(free), unit(1), [needs, ...endless], false),
    ).toBeNull();
  });

  // a buy listing has no pool, so only the units its trades hold count
  const buying = (taken: number): ListingSize => ({
    kind: "buy",
    maxUnits: 3,
    taken,
  });

  test("a buy listing with units left takes claims", () => {
    expect(listingStop([], buying(2), endless, false)).toBeNull();
  });

  test("a buy listing whose trades hold every unit is busy", () => {
    expect(listingStop([], buying(3), endless, false)).toBe("busy");
  });

  test("a buy listing is blocked only by the poster's account", () => {
    expect(listingStop([], buying(0), endless, true)).toBe("blocked");
  });
});

describe("a buy listing's units", () => {
  test("parses the most units with what its trades hold", () => {
    expect(
      listingSize({ id: "l", unitSize: null, maxUnits: 3, taken: 2 }),
    ).toEqual({ kind: "buy", maxUnits: 3, taken: 2 });
  });

  test("leaves a pool listing as its unit size", () => {
    expect(
      listingSize({ id: "l", unitSize: 2, maxUnits: null, taken: 0 }),
    ).toEqual({ kind: "pool", unitSize: 2 });
  });
});

describe("whether a listing reads as a ratio", () => {
  test("a trade taking less than everything it ever offered is a ratio", () => {
    expect(hasRatio(2, 6)).toBe(true);
  });

  test("everything for everything is a bundle", () => {
    expect(hasRatio(3, 3)).toBe(false);
  });
});

describe("what a candidate sees", () => {
  const listing = { stop: null };

  test("a pool all in trades is busy until one ends", () => {
    expect(candidatePanel({ ...listing, stop: "busy" }, candidate())).toBe(
      "busy",
    );
  });

  test("the poster's side stops it as blocked", () => {
    expect(candidatePanel({ ...listing, stop: "blocked" }, candidate())).toBe(
      "blocked",
    );
  });

  test("anything else shows the picker", () => {
    expect(candidatePanel(listing, candidate())).toBe("picker");
    expect(candidatePanel(listing, candidate({ ownAddress: true }))).toBe(
      "blocked",
    );
  });
});

const counterparty = (name: string): TradeParty => ({
  user: null,
  cosmoUsername: name,
  rep: null,
});

/**
 * A trade from the listing that took `tokenIds`, accepted at `acceptedAt`
 * and, once finished, ended at `endedAt` (both in ms).
 */
const trade = (
  status: ListingTrade["status"],
  name: string,
  tokenIds: number[],
  { acceptedAt = 0, endedAt = 0 } = {},
): ListingTrade => {
  const base = {
    tradeId: name,
    claimer: counterparty(name),
    acceptedAt: new Date(acceptedAt),
    tokenIds,
    units: null,
    givenCount: tokenIds.length,
    payment: null,
  };
  switch (status) {
    case "accepted":
      return {
        ...base,
        status,
        deadlineAt: new Date(0),
        nextStep: { kind: "send", count: tokenIds.length },
      };
    case "disputed":
      return {
        ...base,
        status,
        deadlineAt: new Date(0),
        dispute: null,
      };
    default:
      return { ...base, status, endedAt: new Date(endedAt) };
  }
};

describe("where the poster's objekts stand", () => {
  const stand = (
    availability: PoolAvailability,
    trades: ListingTrade[],
    tokenId = 1,
  ) => poolStanding({ tokenId, availability }, trades);
  const left = (at: number): PoolAvailability => ({
    kind: "traded",
    at: new Date(at),
  });

  test("an objekt in a live trade from the listing names its claimer", () => {
    expect(
      stand({ kind: "in_trade" }, [
        trade("completed", "soo", [1]),
        trade("disputed", "minji", [1, 2]),
      ]),
    ).toEqual({ kind: "in_trade", claimer: counterparty("minji") });
  });

  test("one live in a trade from elsewhere names nobody", () => {
    expect(
      stand({ kind: "in_trade" }, [trade("accepted", "minji", [2])]),
    ).toEqual({ kind: "in_trade", claimer: null });
  });

  test("a traded objekt names the claimer of the trade that took it", () => {
    expect(
      stand(left(50), [
        trade("completed", "soo", [1], { acceptedAt: 40, endedAt: 50 }),
        trade("completed", "chuu", [1], { acceptedAt: 10, endedAt: 20 }),
      ]),
    ).toEqual({ kind: "traded", claimer: counterparty("soo") });
  });

  test("one sent in a live trade names its claimer, not gone", () => {
    expect(
      stand(left(50), [trade("accepted", "minji", [1], { acceptedAt: 40 })]),
    ).toEqual({ kind: "sent", claimer: counterparty("minji") });
  });

  test("traded, offered again in an edit, then moved, is gone", () => {
    // the row left when the poster moved it, after soo's trade had ended
    expect(
      stand(left(90), [
        trade("completed", "soo", [1], { acceptedAt: 10, endedAt: 20 }),
      ]),
    ).toEqual({ kind: "gone" });
  });

  test("one that left the pool in no completed or live trade is gone", () => {
    expect(
      stand(left(50), [
        trade("timed_out", "yves", [1], { acceptedAt: 40, endedAt: 60 }),
      ]),
    ).toEqual({ kind: "gone" });
  });
});

describe("the objekt a refused offer names", () => {
  const item = (tokenId: number, serial: number | null): ListingFeedItem => ({
    tokenId,
    serial,
    attributes: attributes("atom02-heejin-101z"),
    collection: null,
  });
  const offer = { picks: [item(1, 21), item(2, null)], given: [item(10, 7)] };

  test("a refusal over the poster's side names one of their picks", () => {
    expect(
      refusedOfferToken(
        { accepter: "from", code: "listing_pick_unavailable", tokenId: 1 },
        offer,
      ),
    ).toEqual({ ...item(1, 21), serial: 21 });
  });

  test("offer_unavailable names the claimer's objekt", () => {
    expect(
      refusedOfferToken(
        { accepter: "from", code: "offer_unavailable", tokenId: 10 },
        offer,
      ),
    ).toEqual({ ...item(10, 7), serial: 7 });
  });

  test("claim_token_unavailable names the accepter's own objekt", () => {
    const own = { code: "claim_token_unavailable", reason: "locked" } as const;
    expect(
      refusedOfferToken({ ...own, accepter: "from", tokenId: 1 }, offer),
    ).toEqual({ ...item(1, 21), serial: 21 });
    expect(
      refusedOfferToken({ ...own, accepter: "to", tokenId: 10 }, offer),
    ).toEqual({ ...item(10, 7), serial: 7 });
  });

  test("an objekt without a known serial names none", () => {
    expect(
      refusedOfferToken(
        { accepter: "from", code: "listing_pick_unavailable", tokenId: 2 },
        offer,
      ),
    ).toBeNull();
  });
});

describe("the poster's tabs", () => {
  const pending = (
    tradeId: string,
    proposedBy: "to" | "from",
  ): ListingOfferSummary => {
    const offer = {
      tradeId,
      claimer: counterparty("x"),
      option: 0,
      parentId: proposedBy === "from" ? "parent" : null,
      picks: [],
      given: [],
      payment: null,
      units: 1,
      parts: { from: "send", to: "send" } satisfies TradeParts,
      expiresAt: new Date(0),
    };
    return proposedBy === "from"
      ? { ...offer, proposedBy }
      : { ...offer, proposedBy, refusal: null };
  };

  test("Offers counts the offers waiting on the poster and Trades only the live trades", () => {
    expect(
      posterTabCounts(
        { takesOffers: true },
        {
          offers: [
            pending("a", "to"),
            pending("b", "from"),
            pending("c", "to"),
          ],
          trades: [
            trade("accepted", "a", [1]),
            trade("disputed", "b", [2]),
            trade("completed", "c", [3]),
          ],
        },
      ),
    ).toEqual([
      { tab: "listing", count: 0 },
      { tab: "offers", count: 2 },
      { tab: "trades", count: 2 },
    ]);
  });

  test("the poster's own counters wait on their claimers, apart from the offers to answer", () => {
    const { received, sent } = posterOffers([
      pending("a", "to"),
      pending("b", "from"),
      pending("c", "to"),
    ]);
    expect(received.map((offer) => offer.tradeId)).toEqual(["a", "c"]);
    expect(sent.map((offer) => offer.tradeId)).toEqual(["b"]);
  });

  test("the page opens on the tab the URL asks for while the listing has it", () => {
    const tabs = posterTabCounts(
      { takesOffers: false },
      { offers: [], trades: [] },
    );
    expect(shownPosterTab("trades", tabs)).toBe("trades");
    expect(shownPosterTab("offers", tabs)).toBe("listing");
  });
});

describe("the claimer's standing on a listing", () => {
  test.each([
    ["the poster's counter waits on them", "from"],
    ["their own offer or counter waits on the poster", "to"],
  ] as const)("a pending offer: %s", (_, proposedBy) => {
    expect(
      claimerStanding({ status: "pending", proposedBy, parentId: null }),
    ).toEqual({
      role: "offerer",
      proposedBy,
    });
  });

  test("a live trade makes them its claimer", () => {
    expect(
      claimerStanding({
        status: "disputed",
        proposedBy: "from",
        parentId: "parent",
      }),
    ).toEqual({ role: "claimer" });
  });

  test("an ended offer leaves them a candidate told how it ended", () => {
    expect(
      claimerStanding({
        status: "expired",
        proposedBy: "from",
        parentId: "parent",
      }),
    ).toEqual({
      role: "candidate",
      endedOffer: { proposedBy: "from", status: "expired" },
    });
  });
});

describe("how an offer ended for its claimer", () => {
  test.each<[string, Parameters<typeof endedOffer>[0], EndedOffer | null]>([
    [
      "the poster declined their offer",
      { status: "declined", proposedBy: "to", parentId: null },
      { proposedBy: "to", status: "declined", counter: false },
    ],
    [
      "the poster declined their counter to the poster's counter",
      { status: "declined", proposedBy: "to", parentId: "parent" },
      { proposedBy: "to", status: "declined", counter: true },
    ],
    [
      "their counter to the poster's counter expired",
      { status: "expired", proposedBy: "to", parentId: "parent" },
      { proposedBy: "to", status: "expired", counter: true },
    ],
    [
      "they withdrew their own offer",
      { status: "withdrawn", proposedBy: "to", parentId: null },
      null,
    ],
    [
      "the poster withdrew their counter",
      { status: "withdrawn", proposedBy: "from", parentId: "parent" },
      { proposedBy: "from", status: "withdrawn" },
    ],
    [
      "they declined the poster's counter",
      { status: "declined", proposedBy: "from", parentId: "parent" },
      null,
    ],
    [
      "the poster's counter went stale",
      { status: "stale", proposedBy: "from", parentId: "parent" },
      { proposedBy: "from", status: "stale" },
    ],
    [
      "their offer was countered",
      { status: "countered", proposedBy: "to", parentId: null },
      null,
    ],
    [
      "a claim that ended was no offer",
      { status: "cancelled", proposedBy: null, parentId: null },
      null,
    ],
  ])("%s", (_, trade, ended) => {
    expect(endedOffer(trade)).toEqual(ended);
  });
});

describe("an offer's stored terms", () => {
  const item = (id: number, sender: "from" | "to", tokenId: number) => ({
    id,
    kind: "objekt" as const,
    sender,
    tokenId,
    amount: null,
    currency: null,
    markedPaidAt: null,
    confirmedAt: null,
    method: null,
  });
  const payment = {
    ...item(9, "to", 0),
    kind: "payment" as const,
    tokenId: null,
    amount: "10.00",
    currency: "USD",
  };

  test("a pool listing's offer takes its picks in units and pays per unit", () => {
    expect(
      storedOfferTerms(
        {
          units: null,
          items: [
            item(1, "from", 1),
            item(2, "from", 2),
            item(3, "to", 10),
            payment,
          ],
        },
        { kind: "pool", unitSize: 1 },
      ),
    ).toEqual({ units: 2, picks: [1, 2], given: [10], amount: 500 });
  });

  test("a buy listing's offer takes the units it recorded", () => {
    expect(
      storedOfferTerms(
        { units: 4, items: [item(1, "to", 10), payment] },
        { kind: "buy", maxUnits: 5 },
      ),
    ).toEqual({ units: 4, picks: [], given: [10], amount: 250 });
  });

  test("picks that no longer make whole units read as none", () => {
    expect(
      storedOfferTerms(
        { units: null, items: [item(1, "from", 1), item(2, "to", 10)] },
        { kind: "pool", unitSize: 2 },
      ),
    ).toBeNull();
  });
});

describe("a listing's options", () => {
  const listing = {
    id: "listing",
    paymentSide: null,
    paymentMethods: [],
    offers: null,
  } satisfies Parameters<typeof listingOptions>[0];
  // a row the listing takes for as long as its pool lasts
  const endless = { id: 1, needed: null, received: 0, taken: 0 };
  const exact = (option: number, slug: string) => ({
    option,
    kind: "exact",
    count: 1,
    ...endless,
    slug,
    artist: "artms",
    member: "HeeJin",
    members: ["HeeJin"],
    collectionNo: slug.slice(slug.lastIndexOf("-") + 1).toUpperCase(),
    season: "Atom02",
    class: "Special",
    onOffline: "online",
  });
  const special = (option: number) => ({
    option,
    kind: "range",
    count: 1,
    ...endless,
    ranges: [
      {
        artists: [],
        members: [],
        seasons: [],
        classes: ["Special"],
        onOfflines: [],
        collectionNos: [],
      },
    ],
  });
  const pay = (option: number, amount: string | null = "3.00") => ({
    option,
    kind: "payment",
    amount,
    currency: "USD",
  });
  const paid = {
    ...listing,
    paymentSide: "to",
    paymentMethods: ["wise"],
    offers: "price_only",
  } satisfies Parameters<typeof listingOptions>[0];
  const price = {
    side: "to",
    currency: "USD",
    methods: ["wise"],
    mode: "price_only",
    amount: 300,
  } satisfies ListingPayment;

  test("a listing of one option reads as it was posted", () => {
    expect(
      listingOptions(listing, [exact(0, "a"), exact(0, "b")]).map((option) =>
        option.wants.map((want) => want.kind === "exact" && want.objekt.slug),
      ),
    ).toEqual([["a", "b"]]);
  });

  test("rows group by option in order, each with its own price", () => {
    const options = listingOptions(paid, [
      special(0),
      exact(2, "c"),
      pay(1),
      pay(2, "1.00"),
    ]);
    expect(options.map((option) => option.wants.length)).toEqual([1, 0, 1]);
    expect(options.map((option) => option.payment)).toEqual([
      null,
      price,
      { ...price, amount: 100 },
    ]);
  });

  test("the poster's payment on top prices every option", () => {
    const options = listingOptions({ ...paid, paymentSide: "from" }, [
      exact(0, "a"),
      pay(0),
      special(1),
    ]);
    expect(options.map((option) => option.payment)).toEqual([
      { ...price, side: "from" },
      { ...price, side: "from" },
    ]);
  });

  test("rows the post and edit paths never write throw", () => {
    // a gap in the options
    expect(() =>
      listingOptions(listing, [exact(0, "a"), exact(2, "b")]),
    ).toThrow();
    // a payment row without the listing's payment columns, and the reverse
    expect(() => listingOptions(listing, [exact(0, "a"), pay(1)])).toThrow();
    expect(() => listingOptions(paid, [exact(0, "a")])).toThrow();
    // the poster's payment outside option 0
    expect(() =>
      listingOptions({ ...paid, paymentSide: "from" }, [
        exact(0, "a"),
        exact(1, "b"),
        pay(1),
      ]),
    ).toThrow();
    // a price on a listing that only takes offers
    expect(() =>
      listingOptions({ ...paid, offers: "offer_only" }, [pay(0)]),
    ).toThrow();
  });
});
