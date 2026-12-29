import type { ListingOfferMode, PaymentMethod } from "@apollo/database/web/types";
import type { ArtistValues } from "@apollo/trades/composer";
import { editListingInputSchema, listingInputSchema } from "@apollo/trades/listing";
import type { ListingPayment, PaymentTerms } from "@apollo/trades/payment";
import { MAX_RANGE_VALUES } from "@apollo/trades/range";
import { describe, expect, test } from "bun:test";
import {
  applyChipUpdate,
  composerBlock,
  emptyListingForm,
  followUnits,
  followUnitSize,
  formUnitSize,
  formValuesToInput,
  leavesTradeOut,
  type ListingFormValues,
  type ListingFormWant,
  listingToFormValues,
  mostTrades,
  paymentPricing,
  type RangeFormFilter,
  rangeToChipFilters,
} from "../src/lib/universal/trade-listing-form";
import type { ListingSize, ListingTrade, TradeListing } from "../src/lib/universal/trade-listings";

// each artist's members, keyed as ranges store artists
const rosters = new Map([
  ["artms", ["HeeJin", "HaSeul", "KimLip", "JinSoul", "Choerry"]],
  ["triples", ["SeoYeon", "HyeRin", "JiWoo"]],
]);

// a slug ends with its collection number, lowercased
const attributes = (slug: string, member: string, artist = "artms") => ({
  slug,
  artist,
  member,
  members: [member],
  collectionNo: slug.slice(slug.lastIndexOf("-") + 1).toUpperCase(),
  season: "Atom02",
  class: "Special",
  onOffline: "online",
});

/**
 * A stored listing as the detail payload carries it: a ratio of one objekt
 * at a time, with one offered objekt and one that left the pool, a tripleS
 * range, an exact row and an "any of" row.
 */
const listing = {
  id: "0b7d6f1e-6a43-4c55-9d3e-2f1b4c8a9e10",
  note: "serials under 1000",
  units: { kind: "pool", unitSize: 1 },
  items: [
    {
      tokenId: 4021,
      serial: 217,
      isReprint: false,
      attributes: attributes("atom02-heejin-201z", "HeeJin"),
      collection: null,
      availability: { kind: "free" },
    },
    {
      tokenId: 3990,
      serial: 41,
      isReprint: false,
      attributes: attributes("atom02-heejin-202z", "HeeJin"),
      collection: null,
      availability: { kind: "traded", at: new Date(0) },
    },
  ],
  options: [
    {
      wants: [
        {
          kind: "range",
          id: 1,
          goal: null,
          count: 5,
          version: null,
          ranges: [
            {
              artist: ["triples"],
              member: [],
              collectionNo: ["101Z"],
              season: ["Atom01", "Binary01"],
              class: ["First"],
              on_offline: [],
            },
          ],
        },
        {
          kind: "exact",
          id: 2,
          goal: null,
          count: 1,
          version: "reprint",
          objekt: attributes("atom02-kimlip-201z", "KimLip"),
          collection: null,
        },
        {
          kind: "choice",
          id: 3,
          goal: null,
          count: 2,
          options: [
            {
              ...attributes("atom02-haseul-201z", "HaSeul"),
              version: "reprint",
              given: null,
              collection: null,
            },
            {
              ...attributes("atom02-jinsoul-201z", "JinSoul"),
              version: null,
              given: null,
              collection: null,
            },
          ],
        },
      ],
      payment: null,
    },
  ],
} satisfies Pick<TradeListing, "id" | "items" | "options" | "note" | "units">;

describe("composer prefill (CMP-04)", () => {
  const values = listingToFormValues(listing);

  test("the stored terms become the form's values", () => {
    expect(values).toEqual({
      offered: [{ tokenId: 4021 }],
      unitSize: 1,
      options: [
        [
          {
            kind: "range",
            count: 5,
            version: null,
            ranges: [
              {
                artist: ["triples"],
                member: [],
                collectionNo: ["101Z"],
                season: ["Atom01", "Binary01"],
                class: ["First"],
                on_offline: [],
              },
            ],
          },
          { kind: "exact", slug: "atom02-kimlip-201z", count: 1, version: "reprint" },
          {
            kind: "choice",
            options: [
              { slug: "atom02-haseul-201z", version: "reprint" },
              { slug: "atom02-jinsoul-201z", version: null },
            ],
            count: 2,
          },
        ],
      ],
      note: "serials under 1000",
    });
  });

  test("submitting unchanged sends exactly the stored terms", () => {
    const submission = formValuesToInput(
      listingInputSchema.parse(values),
      { kind: "edit", listing: { ...listing, ...fillers }, trades: [] },
      rosters,
    );
    expect(submission).toEqual({
      kind: "edit",
      data: {
        listingId: listing.id,
        received: 0,
        offered: [{ tokenId: 4021 }],
        unitSize: 1,
        options: [
          [
            {
              kind: "range",
              count: 5,
              version: null,
              ranges: [
                {
                  artist: ["triples"],
                  member: [],
                  collectionNo: ["101Z"],
                  season: ["Atom01", "Binary01"],
                  class: ["First"],
                  on_offline: [],
                },
              ],
            },
            { kind: "exact", slug: "atom02-kimlip-201z", count: 1, version: "reprint" },
            {
              kind: "choice",
              options: [
                { slug: "atom02-haseul-201z", version: "reprint" },
                { slug: "atom02-jinsoul-201z", version: null },
              ],
              count: 2,
            },
          ],
        ],
        note: "serials under 1000",
      },
    });
  });

  test("editing a listing that trades everything starts at its number, not as a bundle", () => {
    const everything = {
      ...listing,
      units: { kind: "pool", unitSize: 2 } satisfies ListingSize,
      items: listing.items.map((item) => ({
        ...item,
        availability: { kind: "free" as const },
      })),
    };
    expect(listingToFormValues(everything).unitSize).toBe(2);
  });

  test("a pool that fell below the ratio prefills the ratio unchanged and holds Save back", () => {
    // the trade that took 3990 sent it, so it left the pool, and is still live
    const short = {
      ...listing,
      units: { kind: "pool", unitSize: 2 } satisfies ListingSize,
      items: [
        ...listing.items,
        {
          tokenId: 4022,
          serial: 9,
          isReprint: false,
          attributes: attributes("atom02-heejin-203z", "HeeJin"),
          collection: null,
          availability: { kind: "traded" as const, at: new Date(0) },
        },
      ],
    };
    const form = listingToFormValues(short);
    expect(form.offered).toEqual([{ tokenId: 4021 }]);
    expect(form.unitSize).toBe(2);
    expect(block(form)).toBe("ratio");
    expect(block({ ...form, offered: [...form.offered, { tokenId: 5000 }] })).toBeNull();
  });
});

describe("the ratio's unit size", () => {
  test("a ratio is held to a smaller pool and never grows back", () => {
    const clamped = followUnitSize(5, 3);
    expect(clamped).toBe(3);
    expect(followUnitSize(clamped, 6)).toBe(3);
  });

  test("a pool down to the ratio's size keeps it a ratio", () => {
    expect(followUnitSize(2, 2)).toBe(2);
  });

  test("emptying the pool keeps a ratio of at least one", () => {
    expect(followUnitSize(2, 0)).toBe(1);
  });

  test("with nothing offered, a trade takes nothing", () => {
    expect(formUnitSize(emptyListingForm)).toBe(0);
  });

  test("a new listing keeps giving one objekt however many it offers", () => {
    expect(followUnitSize(emptyListingForm.unitSize, 20)).toBe(1);
  });
});

describe('"any of" rows', () => {
  const blockWants = (wants: ListingFormValues["options"][number]) =>
    block({ offered: offered(1), options: [wants] });
  const choice = (slugs: string[]) => ({
    kind: "choice" as const,
    options: slugs.map((slug) => ({ slug })),
    count: 1,
  });
  const slugs = (count: number) =>
    Array.from({ length: count }, (_, i) => `atom02-kimlip-${200 + i}z`);

  test("a row naming fewer than two collections holds Post back", () => {
    expect(blockWants([choice(slugs(1))])).toBe("choice");
    expect(blockWants([choice(slugs(2))])).toBeNull();
  });
});

describe("range rows on submit", () => {
  const artms = ["HeeJin", "HaSeul", "KimLip", "JinSoul", "Choerry"];
  const submit = (member: string[]) =>
    formValuesToInput(
      listingInputSchema.parse({
        offered: [{ tokenId: 9 }],
        options: [[{ kind: "range", count: 1, ranges: [{ member }] }]],
        note: "",
      }),
      { kind: "create" },
      rosters,
    ).data.options[0]?.[0];

  test("a whole group posts as its artist", () => {
    expect(submit(artms)).toMatchObject({
      ranges: [{ artist: ["artms"], member: [] }],
    });
  });

  test("a column past the cap holds Post back before the schema refuses it", () => {
    const member = Array.from({ length: MAX_RANGE_VALUES + 1 }, (_, i) => `m${i}`);
    expect(
      composerBlock({
        offered: 1,
        refused: 0,
        options: [[{ kind: "range", count: 1, ranges: [{ member }] }]],
        offeredPayment: undefined,
        payment: undefined,
        unitSize: undefined,
        maxUnits: undefined,
        trades: undefined,
        rangeMatches: [],
        rosters,
        note: "",
      }),
    ).toBe("range_too_many");
  });
});

describe("range rows with several artists", () => {
  // each artist's values, as the range row's chips read them
  const values: ArtistValues = new Map([
    [
      "artms",
      {
        member: rosters.get("artms") ?? [],
        season: ["Atom01", "Binary01"],
        class: ["First", "Special"],
      },
    ],
    [
      "triples",
      {
        member: rosters.get("triples") ?? [],
        season: ["Atom01", "Binary01", "Cream01"],
        class: ["First", "Double", "Special"],
      },
    ],
  ]);
  const filter = {
    artist: ["triples", "artms"],
    member: [],
    collectionNo: [],
    season: ["Cream01"],
    class: ["First"],
    on_offline: [],
  };

  test("the chips read every artist, in the pickers' ids", () => {
    expect(rangeToChipFilters(filter)).toEqual({
      artists: ["tripleS", "artms"],
      member: [],
      collectionNo: [],
      season: ["Cream01"],
      class: ["First"],
      on_offline: [],
    });
  });

  test("the chips' own filters apply back unchanged", () => {
    expect(applyChipUpdate(filter, rangeToChipFilters(filter), values)).toEqual(filter);
  });

  test("a season picked under an artist that isn't picked adds that artist", () => {
    expect(
      applyChipUpdate({ class: ["First"] }, { season: ["Atom01"], artists: ["tripleS"] }, values),
    ).toEqual({ artist: ["triples"], season: ["Atom01"], class: ["First"] });
  });

  test("an artist none of the row's members belong to holds Post back", () => {
    const blockRange = (range: RangeFormFilter) =>
      block({
        offered: offered(1),
        options: [[{ kind: "range", count: 1, ranges: [range] }]],
      });
    expect(blockRange({ artist: ["triples", "artms"], member: ["JinSoul"] })).toBe(
      "range_artist_unused",
    );
    expect(
      blockRange({
        artist: ["triples", "artms"],
        member: ["JinSoul", "JiWoo"],
      }),
    ).toBeNull();
  });
});

const offered = (count: number) => Array.from({ length: count }, (_, i) => ({ tokenId: i + 1 }));

// why Post is held back for these values, with nothing refused and no range counted
const block = ({
  offered,
  unitSize,
  maxUnits,
  trades,
  options,
  offeredPayment,
  payment,
}: Pick<ListingFormValues, "offered" | "unitSize" | "options" | "offeredPayment" | "payment"> &
  Partial<Pick<ListingFormValues, "maxUnits" | "trades">>) =>
  composerBlock({
    offered: offered.length,
    refused: 0,
    options,
    offeredPayment,
    payment,
    unitSize,
    maxUnits,
    trades,
    rangeMatches: [],
    rosters,
    note: "",
  });

const fillers = {
  createdAt: new Date(0),
  updatedAt: new Date(0),
  bumpedAt: new Date(0),
  poster: null,
  cosmoUsername: null,
  rep: null,
  state: { status: "open" },
  stop: null,
} satisfies Omit<TradeListing, "id" | "items" | "options" | "note" | "units">;

// options of a payment alone as the schema parses them, which no number of trades fills
const asParsed = (options: readonly { wants: never[]; payment: ListingPayment }[]) =>
  options.map((option) => ({ ...option, trades: null }));

describe("a listing that closes once it has everything", () => {
  const goal = (needed: number, received: number) => ({
    needed,
    received,
    // one more is on its way in a live trade, which an edit still counts as needed
    taken: received + 1,
  });
  const heejin = {
    kind: "exact" as const,
    id: 1,
    count: 1,
    version: null,
    objekt: attributes("atom02-heejin-201z", "HeeJin"),
    collection: null,
  };
  const anyOf = {
    kind: "choice" as const,
    id: 2,
    count: 1,
    options: [
      {
        ...attributes("atom02-haseul-201z", "HaSeul"),
        version: null,
        given: "received" as const,
        collection: null,
      },
      {
        ...attributes("atom02-jinsoul-201z", "JinSoul"),
        version: null,
        given: null,
        collection: null,
      },
    ],
  };
  const closing = (options: TradeListing["options"]) =>
    ({ ...listing, options }) satisfies Pick<
      TradeListing,
      "id" | "items" | "options" | "note" | "units"
    >;

  test("an edit starts from what the poster still needs", () => {
    const values = listingToFormValues(
      closing([
        { wants: [{ ...heejin, goal: goal(3, 1) }], payment: null },
        { wants: [{ ...anyOf, goal: goal(2, 1) }], payment: null },
      ]),
    );
    expect(values.options).toEqual([
      [{ kind: "exact", slug: "atom02-heejin-201z", count: 1, version: null }],
      // the one collection left is an exact row
      [{ kind: "exact", slug: "atom02-jinsoul-201z", count: 1, version: null }],
    ]);
    expect(values.trades).toEqual([2, 1]);
  });

  test("rows left asking for the same version of a collection become one", () => {
    const slug = "atom02-jinsoul-201z";
    const rows = (version: "original" | null) =>
      listingToFormValues(
        closing([
          {
            wants: [
              { ...heejin, version, objekt: attributes(slug, "JinSoul"), goal: goal(2, 1) },
              { ...anyOf, goal: goal(2, 1) },
            ],
            payment: null,
          },
        ]),
      ).options;
    expect(rows(null)).toEqual([[{ kind: "exact", slug, count: 2, version: null }]]);
    expect(rows("original")).toEqual([
      [
        { kind: "exact", slug, count: 1, version: "original" },
        { kind: "exact", slug, count: 1, version: null },
      ],
    ]);
  });

  test("one that has all of an option starts from an empty one", () => {
    const values = listingToFormValues(
      closing([
        { wants: [{ ...heejin, goal: goal(1, 1) }], payment: null },
        { wants: [{ ...anyOf, goal: goal(2, 1) }], payment: null },
      ]),
    );
    expect(values.options).toEqual([[]]);
    expect(values.trades).toEqual([1]);
  });

  test("starting empty drops the claimer's payment, not the poster's", () => {
    const done = { ...heejin, goal: goal(1, 1) };
    const price: ListingPayment = {
      side: "to",
      currency: "USD",
      methods: ["wise"],
      mode: "price_only",
      amount: 300,
    };
    // the price may sit in the option that is done or in another
    for (const options of [
      [
        { wants: [], payment: price },
        { wants: [done], payment: null },
      ],
      [
        { wants: [done], payment: null },
        { wants: [], payment: price },
      ],
    ]) {
      expect(listingToFormValues(closing(options))).toMatchObject({
        options: [[]],
        payment: undefined,
      });
    }
    expect(
      listingToFormValues(closing([{ wants: [done], payment: { ...price, side: "from" } }])),
    ).toMatchObject({
      options: [[]],
      offeredPayment: { amount: "3.00" },
      payment: { currency: "USD" },
    });
  });

  test("only a ratio that never closed starts unticked", () => {
    const { units, ...rest } = listing;
    expect(listingToFormValues(listing).trades).toBeUndefined();
    expect(listingToFormValues({ ...rest, units: { ...units, unitSize: 2 } }).trades).toEqual([1]);
  });

  test("how many trades fill each option counts with a ratio, not with a bundle", () => {
    const values: ListingFormValues = {
      ...emptyListingForm,
      offered: offered(3),
      unitSize: 1,
      trades: [2],
      options: [[{ kind: "exact", slug: "a", count: 1 }]],
    };
    // as the server reads what the composer sends
    const submit = (sent: ListingFormValues) =>
      listingInputSchema.parse(
        formValuesToInput(listingInputSchema.parse(sent), { kind: "create" }, rosters).data,
      ).options[0]?.trades;
    expect(submit(values)).toBe(2);
    expect(submit({ ...values, unitSize: undefined })).toBeNull();
  });

  test("an edit leaves out a live trade that no longer brings a whole trade", () => {
    const trade: ListingTrade = {
      tradeId: "1",
      claimer: { user: null, cosmoUsername: null, rep: null },
      acceptedAt: new Date(0),
      tokenIds: [1],
      units: null,
      option: 0,
      given: [{ tokenId: 9, version: null, ...heejin.objekt }],
      payment: null,
      status: "accepted",
      deadlineAt: new Date(0),
      nextStep: null,
    };
    const one = { kind: "exact" as const, slug: heejin.objekt.slug, count: 1 };
    const values = { ...emptyListingForm, offered: offered(3), unitSize: 1, options: [[one]] };
    const added = { ...values, options: [[one, { ...one, slug: "b" }]] };

    const edited = (goalOf: ReturnType<typeof goal> | null, trades = [trade]) => ({
      listing: {
        ...closing([{ wants: [{ ...heejin, goal: goalOf }], payment: null }]),
        ...fillers,
      },
      trades,
    });
    const edit = edited(goal(1, 0));

    expect(leavesTradeOut(values, edit)).toBe(false);
    expect(leavesTradeOut(added, edit)).toBe(true);
    // a trade of a payment alone never counted, and nor does any while the listing never closes
    expect(leavesTradeOut(added, { ...edit, trades: [{ ...trade, given: [] }] })).toBe(false);
    expect(leavesTradeOut({ ...added, trades: undefined }, edit)).toBe(false);
    // the last objekt's one trade is still needed by a listing that closed on it, and no other
    const last = { ...added, offered: offered(1) };
    expect(leavesTradeOut(last, edit)).toBe(true);
    expect(leavesTradeOut(last, edited(null))).toBe(false);
  });

  test('an "any of" row needing more than one of each holds Post back', () => {
    const needing = (trades: number, unitSize: number | undefined) =>
      block({
        offered: offered(3),
        unitSize,
        trades: [trades],
        options: [[{ kind: "choice", options: [{ slug: "a" }, { slug: "b" }], count: 1 }]],
      });
    expect(needing(2, 1)).toBeNull();
    expect(needing(3, 1)).toBe("choice_need");
    expect(needing(3, undefined)).toBeNull();
  });

  test.each([
    // one of the first option and one of the second fill the second
    ["its needs", [2, 1], [], 2],
    ["its needs, each option one short before one fills", [2, 2], [], 3],
    ["its pool", [4, 4], [], 5],
    [
      "its pool while an option asks for a payment alone",
      [1, 1, 1],
      [[{ kind: "payment", amount: "3" }]],
      5,
    ],
    ["its pool while it never closes", undefined, [], 5],
  ] satisfies [string, number[] | undefined, ListingFormValues["options"], number][])(
    "makes as many trades as %s allow",
    (_, trades, extra, expected) => {
      const row = { kind: "exact" as const, slug: "a", count: 1 };
      expect(
        mostTrades({
          offered: offered(5),
          unitSize: 1,
          maxUnits: undefined,
          trades,
          options: [[row], [{ ...row, slug: "b" }], ...extra],
        }),
      ).toBe(expected);
    },
  );
});

describe("payments in the composer", () => {
  const price = {
    side: "to",
    mode: "price_only",
    amount: 300,
    currency: "USD",
    methods: ["paypal_ff", "wise"],
  } satisfies ListingPayment;
  const terms = {
    side: "to",
    mode: "price_only",
    currency: "USD",
    methods: ["paypal_ff", "wise"],
  } satisfies PaymentTerms;
  const sale = {
    ...listing,
    options: [{ wants: [], payment: price }],
  } satisfies Pick<TradeListing, "id" | "items" | "options" | "note" | "units">;

  test("a sale prefills its payment as the last row and sends it back unchanged", () => {
    const values = listingToFormValues(sale);
    expect(values.options).toEqual([[{ kind: "payment", amount: "3.00" }]]);
    expect(values.payment).toEqual({
      currency: "USD",
      methods: ["paypal_ff", "wise"],
      mode: "price_only",
    });
    const submission = formValuesToInput(
      listingInputSchema.parse(values),
      { kind: "edit", listing: { ...sale, ...fillers }, trades: [] },
      rosters,
    );
    expect(submission.data).toMatchObject({
      options: [[{ kind: "payment", amount: "3.00" }]],
      payment: { currency: "USD", methods: ["paypal_ff", "wise"] },
    });
    const parsed = editListingInputSchema.parse(submission.data);
    expect(parsed.payment).toEqual(terms);
    expect(parsed.options).toEqual(asParsed(sale.options));
  });

  test("a sale that only takes offers keeps no asking price through an edit", () => {
    const offerOnly = {
      ...sale,
      options: [{ wants: [], payment: { ...price, mode: "offer_only", amount: null } }],
    } satisfies Pick<TradeListing, "id" | "items" | "options" | "note" | "units">;
    const values = listingToFormValues(offerOnly);
    expect(values.options).toEqual([[{ kind: "payment" }]]);
    const submission = formValuesToInput(
      listingInputSchema.parse(values),
      { kind: "edit", listing: { ...offerOnly, ...fillers }, trades: [] },
      rosters,
    );
    expect(editListingInputSchema.parse(submission.data).options).toEqual(
      asParsed(offerOnly.options),
    );
  });

  test.each([
    ["a fixed price keeps its amount", ["3"], false, ["3"], "price_only"],
    ["a fixed price keeps an empty amount", [""], false, [""], "price_only"],
    ["open to offers with a price", ["3"], true, ["3"], "price_or_offer"],
    ["open to offers with no price", [" "], true, [undefined], "offer_only"],
    ["open to offers with one option's price typed", ["3", ""], true, ["3", ""], "price_or_offer"],
    ["open to offers with no option priced", ["", " "], true, [undefined, undefined], "offer_only"],
  ] satisfies [string, string[], boolean, (string | undefined)[], ListingOfferMode][])(
    "%s",
    (_, typed, open, amounts, mode) => {
      expect(paymentPricing(typed, open)).toEqual({ amounts, mode });
    },
  );

  test("the poster's payment on top prefills as offeredPayment", () => {
    const onTop = { ...price, side: "from" } satisfies ListingPayment;
    const values = listingToFormValues({
      ...listing,
      options: [
        ...listing.options.map((option) => ({ ...option, payment: onTop })),
        ...listing.options.map((option) => ({
          wants: option.wants.slice(1),
          payment: onTop,
        })),
      ],
    });
    expect(values.offeredPayment).toEqual({ amount: "3.00" });
    expect(values.options.flat().some((want) => want.kind === "payment")).toBe(false);
  });

  test("options prefill in order and send back unchanged", () => {
    const special = {
      kind: "range" as const,
      count: 1,
      version: null,
      ranges: [
        {
          artist: [],
          member: [],
          collectionNo: [],
          season: [],
          class: ["Special"],
          on_offline: [],
        },
      ],
    };
    const either = {
      ...listing,
      options: [
        { wants: [{ ...special, id: 1, goal: null }], payment: null },
        { wants: [], payment: price },
      ],
    } satisfies Pick<TradeListing, "id" | "items" | "options" | "note" | "units">;
    const values = listingToFormValues(either);
    expect(values.options).toEqual([[special], [{ kind: "payment", amount: "3.00" }]]);
    const submission = formValuesToInput(
      listingInputSchema.parse(values),
      { kind: "edit", listing: { ...either, ...fillers }, trades: [] },
      rosters,
    );
    expect(editListingInputSchema.parse(submission.data).options).toEqual([
      { wants: [special], payment: null, trades: null },
      { wants: [], payment: price, trades: null },
    ]);
  });

  test("an empty option or two alike hold Post back", () => {
    const payment = { currency: "USD", methods: ["wise"] } as const;
    const two = (options: ListingFormValues["options"]) =>
      block({
        offered: offered(1),
        unitSize: undefined,
        options,
        offeredPayment: undefined,
        payment: { ...payment, methods: [...payment.methods] },
      });
    const exact = { kind: "exact" as const, slug: "a", count: 1 };
    expect(two([[exact], []])).toBe("option_empty");
    expect(two([[]])).toBe("wants");
    expect(
      two([
        [exact, { kind: "payment", amount: "3" }],
        [{ kind: "payment", amount: "3.00" }, exact],
      ]),
    ).toBe("option_repeated");
    expect(two([[exact], [{ kind: "payment", amount: "3" }]])).toBeNull();
    expect(two([[exact], [{ kind: "payment", amount: "3.001" }]])).toBe("payment_amount");
    // slugs compare as the schema reads them, and an "any of" row in any order
    expect(two([[exact], [{ ...exact, slug: " A " }]])).toBe("option_repeated");
    const choice = {
      kind: "choice" as const,
      options: [{ slug: "a" }, { slug: "b" }],
      count: 1,
    };
    expect(two([[choice], [{ ...choice, options: choice.options.toReversed() }]])).toBe(
      "option_repeated",
    );
    expect(two([[choice], [{ ...choice, count: 2 }]])).toBeNull();
    // two rows with no asking price ask for the same offer
    expect(
      block({
        offered: offered(1),
        unitSize: undefined,
        options: [
          [{ kind: "payment", amount: undefined }],
          [{ kind: "payment", amount: undefined }],
        ],
        offeredPayment: undefined,
        payment: {
          ...payment,
          methods: [...payment.methods],
          mode: "offer_only",
        },
      }),
    ).toBe("option_repeated");
  });

  test.each([
    ["an amount that doesn't read", "3.001", ["wise"], "payment_amount"],
    ["an empty amount", "", ["wise"], "payment_amount"],
    ["no methods", "3", [], "payment_methods"],
    ["a set payment", "3", ["wise"], null],
    ["no asking price, which only takes offers", undefined, ["wise"], null],
    ["no asking price and no methods", undefined, [], "payment_methods"],
  ] satisfies [string, string | undefined, PaymentMethod[], string | null][])(
    "%s holds Post back as it should",
    (_, amount, methods, expected) => {
      expect(
        block({
          offered: offered(1),
          unitSize: undefined,
          options: [[{ kind: "payment", amount }]],
          offeredPayment: undefined,
          payment: { currency: "USD", methods },
        }),
      ).toBe(expected);
    },
  );
});

describe("buy listings in the composer", () => {
  const paying = {
    side: "from",
    mode: "price_only",
    amount: 300,
    currency: "USD",
    methods: ["wise"],
  } satisfies ListingPayment;
  const kimlip = {
    kind: "exact" as const,
    id: 1,
    goal: null,
    count: 1,
    version: null,
    objekt: attributes("atom02-kimlip-201z", "KimLip"),
    collection: null,
  };
  // $3 for each KimLip 201Z, up to three
  const buy = {
    ...listing,
    items: [],
    units: { kind: "buy", maxUnits: 3, taken: 1 },
    options: [{ wants: [kimlip], payment: paying }],
  } satisfies Pick<TradeListing, "id" | "items" | "options" | "note" | "units">;

  test("a buy listing prefills its payment and most units and sends them back unchanged", () => {
    const values = listingToFormValues(buy);
    expect(values).toMatchObject({
      offered: [],
      unitSize: undefined,
      maxUnits: 3,
      offeredPayment: { amount: "3.00" },
      options: [[{ kind: "exact", slug: "atom02-kimlip-201z", count: 1 }]],
    });
    const submission = formValuesToInput(
      listingInputSchema.parse(values),
      { kind: "edit", listing: { ...buy, ...fillers }, trades: [] },
      rosters,
    );
    expect(submission.data).toMatchObject({
      offered: [],
      maxUnits: 3,
      offeredPayment: { amount: "3.00" },
    });
    expect(submission.data).not.toHaveProperty("unitSize");
    expect(editListingInputSchema.parse(submission.data).units).toEqual({
      kind: "buy",
      maxUnits: 3,
    });
  });

  test("a buy listing with no asking price keeps none through an edit", () => {
    const offers = {
      ...buy,
      options: [
        {
          wants: [kimlip],
          payment: { ...paying, mode: "offer_only", amount: null },
        },
      ],
    } satisfies Pick<TradeListing, "id" | "items" | "options" | "note" | "units">;
    const values = listingToFormValues(offers);
    expect(values).toMatchObject({
      maxUnits: 3,
      offeredPayment: {},
      payment: { mode: "offer_only" },
    });
    const parsed = listingInputSchema.parse(values);
    expect(parsed.options[0]?.payment).toEqual({
      ...paying,
      mode: "offer_only",
      amount: null,
    });
    const submission = formValuesToInput(
      parsed,
      { kind: "edit", listing: { ...offers, ...fillers }, trades: [] },
      rosters,
    );
    expect(submission.data.offeredPayment).toEqual({});
  });

  test.each([
    [
      "a payment with no objekts buys from one",
      { unitSize: 1 },
      [],
      { amount: "3" },
      { maxUnits: 1 },
    ],
    ["it keeps the units it had", { maxUnits: 4 }, [], { amount: "3" }, { maxUnits: 4 }],
    ["a payment with no asking price buys too", { unitSize: 1 }, [], {}, { maxUnits: 1 }],
    ["objekts end the buying", { maxUnits: 4 }, [{ tokenId: 1 }], { amount: "3" }, { unitSize: 1 }],
    ["no payment ends the buying", { maxUnits: 4 }, [], undefined, { unitSize: 1 }],
    ["a payment on top keeps the ratio", { unitSize: 2 }, [{ tokenId: 1 }], {}, { unitSize: 2 }],
    ["a payment on top keeps a bundle", {}, [{ tokenId: 1 }], { amount: "3" }, {}],
  ] satisfies [
    string,
    Pick<ListingFormValues, "unitSize" | "maxUnits">,
    { tokenId: number }[],
    ListingFormValues["offeredPayment"],
    Pick<ListingFormValues, "unitSize" | "maxUnits">,
  ][])("%s", (_, units, offeredTokens, offeredPayment, expected) => {
    expect(followUnits({ ...units, offered: offeredTokens, offeredPayment })).toEqual(expected);
  });

  test("a buy listing posts with no objekts offered", () => {
    expect(
      block({
        offered: [],
        unitSize: undefined,
        maxUnits: 3,
        options: [[{ kind: "exact", slug: "a", count: 1 }]],
        offeredPayment: { amount: "3" },
        payment: { currency: "USD", methods: ["wise"] },
      }),
    ).toBeNull();
    expect(
      block({
        offered: [],
        unitSize: undefined,
        maxUnits: 3,
        options: [[{ kind: "exact", slug: "a", count: 1 }]],
        offeredPayment: {},
        payment: { currency: "USD", methods: ["wise"], mode: "offer_only" },
      }),
    ).toBeNull();
    expect(
      block({
        offered: [],
        unitSize: undefined,
        options: [[{ kind: "exact", slug: "a", count: 1 }]],
        offeredPayment: undefined,
        payment: undefined,
      }),
    ).toBe("offered");
  });
});

describe("wants held to one version", () => {
  const blockWants = (wants: ListingFormWant[]) =>
    block({
      offered: offered(1),
      unitSize: undefined,
      options: [wants],
      offeredPayment: undefined,
      payment: undefined,
    });

  test("one objekt can be asked for in each version, but not twice in one", () => {
    const row = (version: "original" | "reprint" | null) =>
      ({ kind: "exact", slug: "a", count: 1, version }) satisfies ListingFormWant;
    expect(blockWants([row("original"), row("reprint"), row(null)])).toBeNull();
    expect(blockWants([row("reprint"), row("reprint")])).toBe("exact_repeated");
  });

  test("an any of row can ask for each of its collections in another version", () => {
    const row = (version: "original" | "reprint" | null) =>
      ({
        kind: "choice",
        options: [{ slug: "a", version }, { slug: "b" }],
        count: 1,
      }) satisfies ListingFormWant;
    expect(blockWants([row("reprint"), row("original"), row(null)])).toBeNull();
    expect(blockWants([row("reprint"), row("reprint")])).toBe("choice_repeated");
  });
});
