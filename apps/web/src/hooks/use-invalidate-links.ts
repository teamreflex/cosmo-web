import { announceLinks } from "@/lib/client/links-channel";
import { refetchLinks } from "@/lib/queries/core";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";

/**
 * Refreshes everything that names the viewer by their links after they link,
 * unlink or switch the primary (refetchLinks()), here and in the browser's
 * other tabs.
 */
export function useInvalidateLinks() {
  const queryClient = useQueryClient();
  const router = useRouter();
  return () => {
    announceLinks();
    return refetchLinks(queryClient, router);
  };
}
