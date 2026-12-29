import type { ObjektVersion } from "@apollo/cosmo/reprints";
import type { ListingPayment } from "@apollo/trades/payment";
import type { ObjektAttributes, RangeFilter } from "@apollo/trades/range";
import { describe, expect, test } from "bun:test";
import {
  askingCards,
  askingFullLines,
  askingLines,
  itemLines,
  offeringLines,
  rangeChips,
  slipHides,
  type SlipMode,
} from "../src/lib/universal/listing-slip";
import type { ListingFeedItem, ListingFeedWant } from "../src/lib/universal/trade-listings";

const attributes = (member: string, number: string): ObjektAttributes => ({
  slug: `atom02-${member.toLowerCase()}-${number.toLowerCase()}`,
  artist: "artms",
  member,
  members: [member],
  collectionNo: number,
  season: "Atom02",
  class: "First",
  onOffline: "online",
});

const item = (tokenId: number, member: string, number: string, isReprint = false) =>
  ({
    tokenId,
    serial: tokenId,
    isReprint,
    attributes: attributes(member, number),
    collection: null,
  }) satisfies ListingFeedItem;

const range = (filter: Partial<RangeFilter>): RangeFilter => ({
  artist: [],
  member: [],
  collectionNo: [],
  season: [],
  class: [],
  on_offline: [],
  ...filter,
});

const exact = (
  count: number,
  member: string,
  version: ObjektVersion | null = null,
): ListingFeedWant => ({
  kind: "exact",
  id: 1,
  goal: null,
  count,
  version,
  objekt: attributes(member, "101Z"),
  collection: null,
});

const choiceOf = (member: string, number: string, version: ObjektVersion | null = null) => ({
  ...attributes(member, number),
  version,
  given: null,
  collection: null,
});

const ranges = (
  count: number,
  filters: RangeFilter[],
  version: ObjektVersion | null = null,
): ListingFeedWant => ({
  kind: "range",
  id: 1,
  goal: null,
  count,
  version,
  ranges: filters,
});

const payment: ListingPayment = {
  side: "to",
  currency: "USD",
  methods: [],
  mode: "price_only",
  amount: 300,
};

const kinds = (chips: { kind: string }[]) => chips.map((chip) => chip.kind);

describe("an offered side's chips", () => {
  const chipsOf = (items: ListingFeedItem[], mode: SlipMode) =>
    itemLines(items, mode).flatMap((line) => line.chips);

  test("a compact line folds copies and counts collections past two", () => {
    const chips = chipsOf(
      [
        item(1, "KimLip", "102Z"),
        item(2, "KimLip", "102Z"),
        item(3, "HaSeul", "107Z"),
        item(4, "HaSeul", "108Z"),
      ],
      "compact",
    );
    expect(chips).toMatchObject([
      { kind: "collection", copies: 2, serial: null },
      { kind: "collection", copies: 1, serial: null },
      { kind: "more", count: 1 },
    ]);
  });

  test("a folded chip is a reprint only when every copy is", () => {
    const reprints = [item(1, "KimLip", "102Z", true), item(2, "KimLip", "102Z", true)];
    expect(chipsOf(reprints, "compact")).toMatchObject([{ copies: 2, version: "reprint" }]);
    expect(chipsOf([...reprints, item(3, "KimLip", "102Z")], "compact")).toMatchObject([
      { copies: 3, version: null },
    ]);
  });

  test("a lone token keeps its serial on a compact line", () => {
    expect(chipsOf([item(7, "KimLip", "102Z")], "compact")).toMatchObject([
      { kind: "collection", serial: 7 },
    ]);
  });

  test("a full line gives every token its own chip", () => {
    const chips = chipsOf(
      [item(1, "KimLip", "102Z"), item(2, "KimLip", "102Z"), item(3, "HaSeul", "107Z")],
      "full",
    );
    expect(chips).toMatchObject([{ serial: 1 }, { serial: 2 }, { serial: 3 }]);
  });
});

describe("rangeChips", () => {
  const filter = range({
    artist: ["artms"],
    member: ["HaSeul", "HeeJin", "KimLip"],
    season: ["Atom01", "Binary01"],
    class: ["First", "Double"],
    collectionNo: ["101Z"],
  });

  test("a compact line sums up several values in a column", () => {
    expect(kinds(rangeChips("0", filter, "compact"))).toEqual([
      "artist",
      "member",
      "member",
      "more",
      "seasons",
      "value",
      "values",
    ]);
  });

  test("a full line names every value", () => {
    expect(kinds(rangeChips("0", filter, "full"))).toEqual([
      "artist",
      "member",
      "member",
      "member",
      "seasons",
      "seasons",
      "value",
      "value",
      "value",
    ]);
  });
});

describe("askingLines", () => {
  test("a range row's further ranges read as or, under its one count", () => {
    const lines = askingLines([
      {
        wants: [ranges(2, [range({ member: ["HaSeul"] }), range({ member: ["ChaeWon"] })])],
        payment: null,
      },
    ]);
    expect(lines).toMatchObject([
      { gutter: null, count: 2 },
      { gutter: { kind: "or" }, count: null },
    ]);
  });

  test("further rows and the claimer's payment join with and", () => {
    const lines = askingLines([{ wants: [exact(1, "Xinyu"), exact(1, "Kaede")], payment }]);
    expect(lines.map((line) => line.gutter)).toEqual([null, { kind: "and" }, { kind: "and" }]);
    expect(kinds(lines[2]?.chips ?? [])).toEqual(["payment"]);
  });

  test("a row counts what the poster still needs, or one trade's beside a payment", () => {
    const wants = [{ ...exact(1, "Xinyu"), goal: { needed: 3, received: 0, taken: 0 } }];
    expect(askingLines([{ wants, payment: null }])[0]?.count).toBe(3);
    expect(askingLines([{ wants, payment }])[0]?.count).toBe(1);
    expect(askingLines([{ wants, payment: { ...payment, side: "from" } }])[0]?.count).toBe(1);
  });

  test("each option is numbered on its first line", () => {
    const lines = askingLines([
      { wants: [exact(1, "Xinyu"), exact(1, "Kaede")], payment: null },
      { wants: [exact(1, "Nien")], payment: null },
    ]);
    expect(lines.map((line) => line.gutter)).toEqual([
      { kind: "option", number: 1 },
      { kind: "and" },
      { kind: "option", number: 2 },
    ]);
  });

  test("lines past three are counted on the last one shown", () => {
    const lines = askingLines([
      {
        wants: [exact(1, "Xinyu"), exact(1, "Kaede"), exact(1, "Nien")],
        payment: null,
      },
      { wants: [exact(1, "Yooyeon")], payment: null },
    ]);
    expect(lines).toHaveLength(3);
    expect(lines[2]?.chips.at(-1)).toMatchObject({ kind: "lines", count: 1 });
  });
});

describe("offeringLines", () => {
  test("a buy listing offers its price for each unit", () => {
    const lines = offeringLines(
      {
        items: [],
        options: [
          {
            wants: [exact(1, "KimLip")],
            payment: { ...payment, side: "from" },
          },
        ],
        units: { kind: "buy", maxUnits: 3, taken: 0 },
      },
      "compact",
    );
    expect(lines).toMatchObject([{ gutter: null, chips: [{ kind: "payment", perUnit: true }] }]);
  });

  test("the poster's payment on top follows their objekts with and", () => {
    const lines = offeringLines(
      {
        items: [item(1, "KimLip", "102Z")],
        options: [{ wants: [exact(1, "Kaede")], payment: { ...payment, side: "from" } }],
        units: { kind: "pool", unitSize: 1 },
      },
      "compact",
    );
    expect(lines.map((line) => line.gutter)).toEqual([null, { kind: "and" }]);
  });
});

test("a want held to one version says so on every line, and an any of row on each choice", () => {
  const [collection, choices, first, second] = askingFullLines([
    {
      wants: [
        exact(1, "Kaede", "original"),
        {
          kind: "choice",
          id: 1,
          goal: null,
          count: 1,
          options: [choiceOf("HeeJin", "201Z", "reprint"), choiceOf("Choerry", "101Z")],
        },
        ranges(1, [range({ member: ["Nien"] }), range({ member: ["Kotone"] })], "reprint"),
      ],
      payment: null,
    },
  ]);
  expect(collection?.chips).toMatchObject([{ kind: "collection", version: "original" }]);
  expect(choices?.chips).toMatchObject([{ version: "reprint" }, { version: null }]);
  expect(first?.chips.at(-1)).toMatchObject({ kind: "version", version: "reprint" });
  expect(second?.chips.at(-1)).toMatchObject({ kind: "version", version: "reprint" });
});

test("askingCards takes the first three pictures across options", () => {
  const cards = askingCards([
    {
      wants: [
        {
          kind: "choice",
          id: 1,
          goal: null,
          count: 1,
          options: [choiceOf("Kaede", "313Z"), choiceOf("Xinyu", "301A")],
        },
      ],
      payment: null,
    },
    { wants: [ranges(1, [range({ member: ["Nien"] })])], payment: null },
    { wants: [exact(1, "Kaede")], payment: null },
  ]);
  expect(kinds(cards)).toEqual(["objekt", "objekt", "range"]);
});

describe("full lines", () => {
  test("an any of row's choices share a line marked as a choice", () => {
    const lines = askingFullLines([
      {
        wants: [
          {
            kind: "choice",
            id: 1,
            goal: null,
            count: 2,
            options: [choiceOf("Xinyu", "351A"), choiceOf("Xinyu", "352A")],
          },
        ],
        payment: null,
      },
    ]);
    expect(lines).toMatchObject([
      {
        count: 2,
        anyOf: true,
        chips: [{ kind: "collection" }, { kind: "collection" }],
      },
    ]);
  });

  test("offered tokens share a line, each with its serial", () => {
    const lines = itemLines([item(1, "HeeJin", "348Z"), item(2, "HeeJin", "348Z")], "full");
    expect(lines.map((line) => line.chips)).toMatchObject([[{ serial: 1 }, { serial: 2 }]]);
  });
});

describe("slipHides", () => {
  test("a row naming everything has nothing to expand", () => {
    expect(
      slipHides(
        askingLines([
          {
            wants: [ranges(1, [range({ season: ["Atom02"] })])],
            payment: null,
          },
        ]),
      ),
    ).toBe(false);
  });

  test("collections past two, or seasons summed up, are hidden", () => {
    expect(
      slipHides(
        offeringLines(
          {
            items: [item(1, "HeeJin", "347Z"), item(2, "HeeJin", "348Z"), item(3, "Xinyu", "364Z")],
            options: [{ wants: [exact(1, "Kaede")], payment: null }],
            units: { kind: "pool", unitSize: 1 },
          },
          "compact",
        ),
      ),
    ).toBe(true);
    expect(
      slipHides(
        askingLines([
          {
            wants: [ranges(1, [range({ season: ["Atom01", "Binary01"] })])],
            payment: null,
          },
        ]),
      ),
    ).toBe(true);
  });
});
