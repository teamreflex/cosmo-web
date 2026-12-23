import { getDaysInMonth } from "date-fns";
import { toZonedTime } from "date-fns-tz";

// days in a given UTC month, independent of the system TZ
function getUtcDaysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

/**
 * COMO an artist's objekts drop on one day of every month: the UTC day they
 * were minted on.
 */
export type ComoDrop = {
  artistId: string;
  day: number;
  amount: number;
};

type Calendar = {
  [day: number]: {
    [artistId: string]: {
      count: number;
      carried: number;
    };
  };
};

/**
 * Build a breakdown per day and per contract of all Como drops.
 */
export function buildCalendar(date: Date, drops: ComoDrop[], timezone: string) {
  const calendar: Calendar = {};

  // the displayed local month, interpreted in the viewer's timezone
  const dateInZone = toZonedTime(date, timezone);
  const displayedYear = dateInZone.getFullYear();
  const displayedMonth = dateInZone.getMonth();
  const lastDayOfMonth = getUtcDaysInMonth(displayedYear, displayedMonth);

  /**
   * A 00:00 UTC drop lands on its own local day or the one before, so the
   * displayed local month takes drops from its UTC month and the next.
   */
  const candidates = [
    { year: displayedYear, month: displayedMonth },
    displayedMonth === 11
      ? { year: displayedYear + 1, month: 0 }
      : { year: displayedYear, month: displayedMonth + 1 },
  ];

  for (const drop of drops) {
    for (const { year, month } of candidates) {
      const daysInUtcMonth = getUtcDaysInMonth(year, month);
      // COSMO carries day-31 mints to the last day in shorter UTC months
      const cappedDay = Math.min(drop.day, daysInUtcMonth);
      const wasCarried = drop.day > daysInUtcMonth;

      const dropUtc = new Date(Date.UTC(year, month, cappedDay));
      const dropInZone = toZonedTime(dropUtc, timezone);

      // skip drops that fall outside the displayed local month
      if (dropInZone.getMonth() !== displayedMonth || dropInZone.getFullYear() !== displayedYear) {
        continue;
      }

      const day = dropInZone.getDate();

      const dayCell = (calendar[day] ??= {});
      const artistCell = (dayCell[drop.artistId] ??= {
        count: 0,
        carried: 0,
      });
      artistCell.count += drop.amount;

      // the carried-over badge marks the month's last local day, not the cell
      // the capped drop's count landed on — in negative-GMT zones the 00:00
      // UTC drop event shifts a day earlier, so they aren't the same day
      if (wasCarried) {
        const lastDayCell = (calendar[lastDayOfMonth] ??= {});
        const carriedCell = (lastDayCell[drop.artistId] ??= {
          count: 0,
          carried: 0,
        });
        carriedCell.carried += drop.amount;
      }
    }
  }

  return calendar;
}

/**
 * Get an array of days in the given month.
 */
export function getDays(date: Date) {
  return Array.from({ length: getDaysInMonth(date) }, (_, i) => i + 1);
}

export type ComoBalance = {
  id: string;
  owner: string;
  amount: number;
};
