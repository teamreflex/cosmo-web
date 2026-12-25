import { toZonedTime } from "date-fns-tz";
import * as z from "zod";

/**
 * The moment a COMO calendar is built for: the request's `now` param, a unix
 * timestamp in seconds or milliseconds, or the current time without one.
 * Seconds may carry a fraction, as `time.time()` prints them.
 * The limit is the end of the year 9999 in milliseconds. A timestamp in microseconds is past it,
 * and would otherwise give a calendar tens of thousands of years away.
 */
export const calendarDateSchema = z.coerce
  .number()
  .positive()
  .max(253_402_300_799_999)
  .optional()
  .transform((timestamp) =>
    timestamp === undefined
      ? new Date()
      : new Date(timestamp < 10000000000 ? timestamp * 1000 : timestamp),
  );

/**
 * The query params of the public API's calendar routes.
 * date-fns-tz turns a zone it can't read into an invalid date, which matches no day, so the
 * calendar would come out empty rather than fail.
 */
export const calendarParamsSchema = z.object({
  now: calendarDateSchema,
  tz: z
    .string()
    .default("UTC")
    .refine((timezone) => !isNaN(toZonedTime(0, timezone).getTime()), {
      error: "Unknown timezone",
    }),
});
