import { describe, expect, it, test } from "bun:test";
import {
  askingQualifier,
  type CardObjekt,
  type CardOffering,
  type CardOption,
  cardScene,
  type ListingCard,
  offeringQualifier,
} from "../src/lib/universal/listing-card";

const objekt = (name: string): CardObjekt => ({
  name,
  image: `https://cdn.test/${name}.webp`,
  frame: "#cde1fe",
});

const pool = (
  count: number,
  extra: Partial<Extract<CardOffering, { kind: "objekts" }>> = {},
): CardOffering => ({
  kind: "objekts",
  objekts: ["A", "B", "C"].slice(0, count).map(objekt),
  count,
  serial: count === 1 ? 1204 : null,
  unit: null,
  payment: null,
  ...extra,
});

const exact = (name: string, count = 1): CardOption["wants"][number] => ({
  kind: "exact",
  count,
  objekt: objekt(name),
});

const listing = (
  offering: CardOffering,
  options: CardOption[],
): ListingCard => ({
  types: [],
  poster: { kind: "deleted", name: "Deleted user" },
  offering,
  options,
  ratio: null,
});

describe("offeringQualifier", () => {
  it.each([
    [pool(3, { count: 6, unit: 2 }), "any 2 of 6"],
    [pool(3, { count: 20 }), "all 20"],
    [pool(1), "A"],
  ] satisfies [CardOffering, string][])("%#", (offering, expected) => {
    expect(offeringQualifier(offering)).toBe(expected);
  });
});

describe("askingQualifier", () => {
  const price = { amount: "$12.00", priced: true, lines: [], beside: "$12.00" };
  const choice = (count: number): CardOption["wants"][number] => ({
    kind: "choice",
    count,
    objekts: ["A", "B", "C", "D"].map(objekt),
  });

  it.each([
    [
      [
        { wants: [exact("A")], price: null },
        { wants: [], price },
      ],
      "one of 2",
    ],
    [[{ wants: [exact("A", 20)], price: null }], "A"],
    [[{ wants: [choice(1)], price: null }], "any one of 4"],
    [[{ wants: [choice(3)], price: null }], "any 3 of 4"],
    [[{ wants: [exact("A"), exact("B", 2)], price: null }], "all 3"],
  ] satisfies [CardOption[], string][])("%#", (options, expected) => {
    expect(askingQualifier(options, "any one of")).toBe(expected);
  });
});

describe("cardScene", () => {
  const pills = (card: ListingCard) =>
    cardScene(card, "any one of").pills.map((pill) => pill.text);

  test("a fan counts the objekts it doesn't draw", () => {
    expect(
      pills(
        listing(pool(3, { count: 100 }), [
          {
            wants: [
              {
                kind: "choice",
                count: 1,
                objekts: Array.from({ length: 30 }, (_, index) =>
                  objekt(`${index}`),
                ),
              },
            ],
            price: null,
          },
        ]),
      ),
    ).toEqual(["+97", "+27"]);
  });

  test("copies of one objekt show their serial and their count", () => {
    expect(
      pills(listing(pool(1), [{ wants: [exact("A", 20)], price: null }])),
    ).toEqual(["#01204", "×20"]);
  });
});
