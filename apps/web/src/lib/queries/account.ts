import { $checkAccountDeletion } from "@/lib/functions/account";
import { $checkCosmoUnlink } from "@/lib/functions/auth";
import { isExpectedError } from "@/lib/universal/errors/expected";
import { queryOptions } from "@tanstack/react-query";

// a refusal is the answer, so only a genuine failure is tried again
const retryFailure = (failures: number, error: Error) => failures < 3 && !isExpectedError(error);

/**
 * Whether the viewer may delete their account, and how they confirm it. The
 * answer depends on who is signed in and how recently, and can change at any
 * moment, so it isn't prefetched and is fetched again on each open. Suspense
 * keeps an answer for at least a second, so reopening within it reuses it.
 */
export const accountDeletionQuery = queryOptions({
  queryKey: ["account-deletion"],
  queryFn: ({ signal }) => $checkAccountDeletion({ signal }),
  retry: retryFailure,
  staleTime: 0,
  gcTime: 0,
});

export const cosmoUnlinkKey = ["cosmo-unlink"] as const;

/**
 * Whether the viewer may unlink one of their COSMO accounts, or what blocks
 * it. Fetched again on each open of the Unlink dialog, as the deletion check
 * is.
 */
export const cosmoUnlinkQuery = (address: string) =>
  queryOptions({
    queryKey: [...cosmoUnlinkKey, address],
    queryFn: ({ signal }) => $checkCosmoUnlink({ data: { address }, signal }),
    retry: retryFailure,
    staleTime: 0,
    gcTime: 0,
  });
