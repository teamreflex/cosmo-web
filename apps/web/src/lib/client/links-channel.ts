import { refetchLinks } from "@/lib/queries/core";
import type { QueryClient } from "@tanstack/react-query";
import type { AnyRouter } from "@tanstack/react-router";

let channel: BroadcastChannel | undefined;

// the tab's end of the channel its browser's tabs share, which hears what the others post and never its own
function linksChannel() {
  return (channel ??= new BroadcastChannel("cosmo-links"));
}

/**
 * Tells the browser's other tabs that the viewer linked, unlinked or
 * switched their primary in this one.
 */
export function announceLinks() {
  linksChannel().postMessage(null);
}

/**
 * Refreshes this tab's links (refetchLinks()) whenever another tab
 * announces a change, so its account pickers and owner controls never name
 * an account the viewer unlinked there.
 */
export function followLinks(
  queryClient: QueryClient,
  router: Pick<AnyRouter, "invalidate">,
) {
  linksChannel().addEventListener(
    "message",
    () => void refetchLinks(queryClient, router),
  );
}
