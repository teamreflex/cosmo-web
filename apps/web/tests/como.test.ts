import { describe, expect, it } from "bun:test";
import { buildCalendar } from "../src/lib/universal/como";
import { calendarDateSchema, calendarParamsSchema } from "../src/lib/universal/schema/como";
import { gmt7UserDrops, nztUserDrops } from "./fixtures/como-objekts";

// Sums per-artist count across all days for a given calendar.
function totals(cal: ReturnType<typeof buildCalendar>) {
  const out: Record<number, number> = {};
  for (const [day, artists] of Object.entries(cal)) {
    out[Number(day)] = Object.values(artists).reduce((s, a) => s + (a?.count ?? 0), 0);
  }
  return out;
}

// Sums per-artist carried across all days for a given calendar.
function carried(cal: ReturnType<typeof buildCalendar>) {
  const out: Record<number, number> = {};
  for (const [day, artists] of Object.entries(cal)) {
    const c = Object.values(artists).reduce((s, a) => s + (a?.carried ?? 0), 0);
    if (c > 0) out[Number(day)] = c;
  }
  return out;
}

describe("buildCalendar", () => {
  describe("system-TZ agnostic", () => {
    it("produces identical output across host TZs", () => {
      // reading the host's local TZ, such as `getDaysInMonth` in local time,
      // gives negative-GMT browsers a phantom carry
      const originalTz = process.env.TZ;

      function buildIn(tz: string) {
        process.env.TZ = tz;
        // Date constructions happen here so they pick up the new TZ
        return buildCalendar(
          new Date("2026-05-15T12:00:00Z"),
          gmt7UserDrops,
          "America/Los_Angeles",
        );
      }

      try {
        const utc = buildIn("UTC");
        const la = buildIn("America/Los_Angeles");
        const nz = buildIn("Pacific/Auckland");

        expect(la).toEqual(utc);
        expect(nz).toEqual(utc);
      } finally {
        if (originalTz === undefined) {
          delete process.env.TZ;
        } else {
          process.env.TZ = originalTz;
        }
      }
    });
  });

  describe("NZT", () => {
    // COMO totals per day in May 2026 for the fixture owner, verified against
    // their COSMO calendar. May has 31 days, so day-31 mints land natively on
    // the 31st and no carryover occurs. Days 1 and 28 read 10/6 here (the
    // indexer mint-day anchoring) vs COSMO's 9/7 — one Special that COSMO
    // anchors a day later; a known 1-COMO quirk we don't replicate.
    const expectedByDay = {
      1: 10,
      2: 15,
      3: 10,
      4: 15,
      5: 7,
      6: 4,
      7: 13,
      9: 2,
      10: 5,
      11: 5,
      12: 82,
      14: 4,
      15: 3,
      16: 10,
      17: 4,
      18: 4,
      19: 7,
      20: 2,
      21: 8,
      22: 10,
      23: 10,
      24: 19,
      25: 5,
      26: 18,
      27: 13,
      28: 6,
      29: 16,
      30: 6,
      31: 7,
    };

    it("groups objekts by viewer-local day of the drop event", () => {
      // May 2026 has 31 days, so no carryover should occur.
      const cal = buildCalendar(new Date("2026-05-09T00:00:00Z"), nztUserDrops, "Pacific/Auckland");
      expect(totals(cal)).toEqual(expectedByDay);
      expect(carried(cal)).toEqual({});
    });

    it("renders the full April calendar with day-31 mints capped onto day 30", () => {
      // April mirrors May's day-by-day distribution, with one difference:
      // April has no 31st, so the 7 COMO from day-31 mints (5 Specials + 1
      // Premier@2) cap onto day 30 — 6 native + 7 = 13, carried 7 — and day
      // 31 is absent. Verified against COSMO, which renders April 30 as
      // "11+2" (the same Premier that sits on day 31 in May). Days 24/25/27
      // read higher than COSMO's April here because the calendar is
      // forward-looking: it projects current holdings across the whole month
      // regardless of when each objekt was received.
      const { 31: _, ...aprilExpectedByDay } = {
        ...expectedByDay,
        30: 13,
      };

      const cal = buildCalendar(new Date("2026-04-15T00:00:00Z"), nztUserDrops, "Pacific/Auckland");

      expect(totals(cal)).toEqual(aprilExpectedByDay);
      expect(carried(cal)).toEqual({ 30: 7 });
      expect(cal[31]).toBeUndefined();
    });
  });

  describe("GMT-7", () => {
    // baseline COMO totals per day in May 2026 as displayed by COSMO for
    // the GMT-7 user. 00:00 UTC drops land at 17:00 the previous local
    // day (PDT -7), so UTC day D drops on local day D-1; UTC day 1 wraps
    // onto the local month's last day via the next UTC month's drop.
    // Days 1-22 are user-verified; days 23-31 are model-predicted.
    const expectedByDay = {
      1: 5,
      2: 6,
      3: 2,
      4: 2,
      5: 1,
      6: 7,
      8: 1,
      9: 4,
      10: 4,
      11: 1,
      12: 3,
      13: 4,
      14: 2,
      15: 1,
      16: 1,
      17: 1,
      18: 2,
      19: 1,
      20: 0,
      21: 1,
      22: 3,
    };

    it("groups objekts by viewer-local day of the drop event", () => {
      // May 2026 has 31 days, so no UTC-month carryover should occur.
      const cal = buildCalendar(
        new Date("2026-05-15T12:00:00Z"),
        gmt7UserDrops,
        "America/Los_Angeles",
      );
      const cosmo = totals(cal);
      for (const [day, expected] of Object.entries(expectedByDay)) {
        expect(cosmo[Number(day)] ?? 0).toBe(expected);
      }
      expect(carried(cal)).toEqual({});
    });

    it("collapses days 29-31 in February (non-leap)", () => {
      // Feb 2026 (non-leap): UTC days 29/30/31 all carry to UTC day 28,
      // their counts landing on local day 27 alongside the native UTC-day-28
      // mint. UTC day 1 from the next UTC month wraps onto local day 28 — the
      // month's last local day, where the carried-over badge belongs.
      const cal = buildCalendar(
        new Date("2026-02-15T00:00:00Z"),
        gmt7UserDrops,
        "America/Los_Angeles",
      );

      // day 27: 1 native (UTC 28) + 6 (UTC 29) + 2 (UTC 30) + Premier@2
      // (UTC 31) = 11
      expect(cal[27]?.artms?.count).toBe(11);
      expect(cal[27]?.artms?.carried).toBe(0);
      // day 28: UTC-day-1 wrap (count 4); carries the month's badge (6+2+2=10)
      expect(cal[28]?.artms?.count).toBe(4);
      expect(cal[28]?.artms?.carried).toBe(10);
      expect(cal[29]).toBeUndefined();
      expect(cal[30]).toBeUndefined();
      expect(cal[31]).toBeUndefined();
    });
  });
});

describe("calendarDateSchema", () => {
  it.each([
    ["the last value read as seconds", "9999999999", 9999999999000],
    ["the first value read as milliseconds", "10000000000", 10000000000],
    ["seconds with a fraction", "1731571200.5", 1731571200500],
    ["the last millisecond of the year 9999", "253402300799999", 253402300799999],
  ])("reads %s", (_, now, expected) => {
    expect(calendarDateSchema.parse(now).getTime()).toBe(expected);
  });

  it.each([
    ["0", "0"],
    ["the first millisecond of the year 10000", "253402300800000"],
    ["microseconds", "1766600000000000"],
  ])("refuses %s", (_, now) => {
    expect(calendarDateSchema.safeParse(now).success).toBe(false);
  });
});

describe("calendarParamsSchema", () => {
  it("refuses a timezone that would give an empty calendar", () => {
    expect(calendarParamsSchema.safeParse({ tz: "Not/AZone" }).success).toBe(false);
  });
});
