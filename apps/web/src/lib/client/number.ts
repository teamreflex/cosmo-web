import { getLocale } from "@/i18n/runtime";

/**
 * A count in the app locale, which the server and the browser agree on.
 * A bare `toLocaleString()` uses the locale of whichever one runs it.
 */
export function formatCount(count: number) {
  return count.toLocaleString(getLocale());
}
