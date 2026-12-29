import { describe, expect, test } from "bun:test";
import type { NumberPool } from "../src/lib/universal/grid";
import { gridListingTerms } from "../src/lib/universal/grid-listing";

// a number's pool holding one transferable copy per serial, pooling the Z collection and any others
function pool(collectionNo: string, serials: number[], designations = ["z"]): NumberPool {
  const slugs = designations.map((designation) => `atom02-heejin-${collectionNo}${designation}`);
  return {
    collectionNo,
    slug: slugs[0] ?? "",
    slugs,
    frontImage: "",
    frontImageVersion: null,
    usable: serials.length,
    total: serials.length,
    nonTransferable: [],
    transferable: serials.map((serial) => ({
      tokenId: `${collectionNo}${serial}`,
      serial,
      collectionNo: `${collectionNo}Z`,
    })),
  };
}

// 117 five times, 118 twice, 119 once and 120 never: eight copies, two grids' worth
const numbers = [
  pool("117", [1, 2, 3, 4, 5]),
  pool("118", [1, 2]),
  pool("119", [1]),
  pool("120", []),
];

describe("gridListingTerms", () => {
  test("trades each spare for one copy of any short collection", () => {
    const { values, spares } = gridListingTerms(numbers, 2, new Set());

    expect(spares.map((spare) => spare.tokenId)).toEqual(["1175", "1174", "1173"]);
    expect(values.offered).toEqual([{ tokenId: 1175 }, { tokenId: 1174 }, { tokenId: 1173 }]);
    expect(values.unitSize).toBe(1);
    expect(values.options).toEqual([
      [
        {
          kind: "choice",
          options: [{ slug: "atom02-heejin-119z" }, { slug: "atom02-heejin-120z" }],
          count: 1,
        },
      ],
    ]);
  });

  test("offers no more spares than copies are missing", () => {
    const { values } = gridListingTerms(numbers, 1, new Set());

    expect(values.offered).toEqual([{ tokenId: 1175 }]);
    // a number, not a bundle, so objekts added in the composer don't join the one trade
    expect(values.unitSize).toBe(1);
    expect(values.options).toEqual([[{ kind: "exact", slug: "atom02-heejin-120z", count: 1 }]]);
  });

  test("asks for a short number's A and Z collections alike", () => {
    const { values } = gridListingTerms(
      [pool("117", [1, 2]), pool("118", [], ["z", "a"])],
      1,
      new Set(),
    );

    expect(values.options).toEqual([
      [
        {
          kind: "choice",
          options: [{ slug: "atom02-heejin-118z" }, { slug: "atom02-heejin-118a" }],
          count: 1,
        },
      ],
    ]);
  });
});
