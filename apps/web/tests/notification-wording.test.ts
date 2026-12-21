import { describe, expect, test } from "bun:test";
import { offerWording } from "../src/lib/universal/notifications";

/**
 * The bell words an answer to the recipient's offer by what the trade was, so any counter reads
 * as one whoever sent it, and only first offers say where they were sent.
 */
describe("the wording of an answer to the recipient's offer", () => {
  test.each([
    ["a direct offer", { onListing: false, counters: null }, "direct"],
    ["an offer on a listing", { onListing: true, counters: null }, "listing"],
    ["a direct counter", { onListing: false, counters: "offer" }, "counter"],
    [
      "the poster's counter on a listing",
      { onListing: true, counters: "offer" },
      "counter",
    ],
    [
      "the claimer's counter to the poster's counter",
      { onListing: true, counters: "counter" },
      "counter",
    ],
  ] as const)("%s", (_, fields, wording) => {
    expect(offerWording(fields)).toBe(wording);
  });
});
