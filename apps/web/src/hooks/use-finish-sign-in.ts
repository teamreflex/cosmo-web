import { currentAccountQuery, removeViewerQueries } from "@/lib/queries/core";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";

/**
 * Turns the page over to the account an email sign-in or sign-up just opened a
 * session for, then goes to the path that asked for it, or the home page.
 * The refetch unmounts the signed-out navbar and any dialog it holds.
 */
export function useFinishSignIn() {
  const router = useRouter();
  const queryClient = useQueryClient();

  return async (callbackURL = "/") => {
    removeViewerQueries(queryClient);
    await queryClient.invalidateQueries({ queryKey: currentAccountQuery.queryKey });
    await router.invalidate();
    void router.navigate({ href: callbackURL });
  };
}
