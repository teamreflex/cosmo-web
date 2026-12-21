import { describe, expect, it } from "bun:test";
import { estimateAbove, estimateSerials, SERIAL_CUTOFF } from "../src";
import { hideSerials, loadFixture, misses, serialsOf } from "./fixture";

describe("digital collections", () => {
  it("drifts low after serials COSMO assigned but never minted, until one is confirmed", async () => {
    /**
     * binary02-dahyun-102z skips #2501-#2504: token 21176126 is #2500 and the
     * collection's next token, 21176660, is #2505. Every real serial after
     * #2500 is hidden.
     */
    const fixture = await loadFixture("binary02-dahyun-102z");
    const { collection, truth } = hideSerials(
      fixture.collection,
      SERIAL_CUTOFF,
      (objekt) => objekt.tokenId > 21176126 && objekt.serial > 0,
    );

    const before = serialsOf(estimateSerials(collection, new Map()));
    expect(before.get(21176660)).toBe(2501);
    expect(misses(truth, before, -4)).toEqual([]);

    const after = serialsOf(
      estimateSerials(collection, new Map([[21176660, 2505]])),
    );
    expect(misses(truth, after)).toEqual([]);
  });

  it("leaves objekts minted before the cutoff alone", async () => {
    const fixture = await loadFixture("binary02-dahyun-102z");
    const updates = estimateSerials(fixture.collection, new Map());
    const before = new Set(
      fixture.collection.objekts
        .filter((objekt) => objekt.mintedAt <= SERIAL_CUTOFF)
        .map((objekt) => objekt.tokenId),
    );
    expect(updates.filter((update) => before.has(update.tokenId))).toEqual([]);
  });

  it("counts a claim block's whole width", async () => {
    /**
     * atom02-choerry-101z holds a 400-serial claim block from 2026-07-15,
     * with 70 of its ids claimed. Token 29273487 is #4616 in the COSMO app:
     * 4,216 objekts outside the block up to it, plus the block's 400.
     * Counting only the claims put it at #4286.
     */
    const fixture = await loadFixture("atom02-choerry-101z");
    const serials = serialsOf(estimateSerials(fixture.collection, new Map()));
    expect(serials.get(29273487)).toBe(4616);
    // below the block nothing moves
    expect(serials.get(24976406)).toBe(17);
    // a claim takes its place in the block: 866 objekts precede the block's first id, 27653653
    expect(serials.get(27653656)).toBe(870);
  });

  it("numbers the objekts above an anchor as it numbers them in the whole collection", async () => {
    /**
     * binary02-dahyun-102z with every serial after #2500 hidden.
     * Token 21176126 is #2500, and the objekts above it are counted on from it without the
     * 2,500 below.
     */
    const fixture = await loadFixture("binary02-dahyun-102z");
    const { collection } = hideSerials(
      fixture.collection,
      SERIAL_CUTOFF,
      (objekt) => objekt.tokenId > 21176126 && objekt.serial > 0,
    );
    const anchor = collection.objekts.find(
      (objekt) => objekt.tokenId === 21176126,
    );
    if (anchor === undefined) {
      throw new Error("the fixture lost its anchor");
    }
    const above = collection.objekts.filter(
      (objekt) => objekt.tokenId > anchor.tokenId,
    );

    // without a confirmation, then with one above the anchor
    for (const confirmations of [new Map(), new Map([[21176660, 2505]])]) {
      expect(estimateAbove(anchor, above, confirmations)).toEqual(
        estimateSerials(collection, confirmations),
      );
    }
  });
});
