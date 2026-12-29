import { useSyncExternalStore } from "react";

export const MOBILE_BREAKPOINT = 768; // tailwind's md breakpoint

const MOBILE_QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`;

function subscribe(callback: () => void) {
  const mql = window.matchMedia(MOBILE_QUERY);
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
}

/**
 * Whether the viewport is at least the `md` breakpoint, which the server assumes it is.
 * Each caller subscribes for itself rather than through a context, because a phone changes the
 * answer as it hydrates, and a changed context makes React hydrate everything under it at once.
 * It reads the media query, not `window.innerWidth`: a phone widens `innerWidth` to fit content
 * that overflows the screen, so it would follow whatever the breakpoint made the page render.
 */
export function useMediaQuery() {
  return useSyncExternalStore(
    subscribe,
    () => !window.matchMedia(MOBILE_QUERY).matches,
    () => true,
  );
}
