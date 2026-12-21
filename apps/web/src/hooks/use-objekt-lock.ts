import { useProfileTarget } from "@/hooks/use-profile";
import { formatError } from "@/lib/client/errors";
import { $toggleObjektLock } from "@/lib/functions/collection";
import { track } from "@/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { toast } from "sonner";

const route = getRouteApi("/@{$username}");

/**
 * Lock or unlock one of the profile's objekts, which marks it as not up for trade.
 */
export function useToggleObjektLock(tokenId: number, isLocked: boolean) {
  const queryClient = useQueryClient();
  const targetAccountOptions = route.useRouteContext({
    select: (context) => context.targetAccountOptions,
  });
  // the profile's account, one of the viewer's own
  const address = useProfileTarget((target) => target.cosmo.address);
  const mutation = useMutation({
    mutationFn: $toggleObjektLock,
    onSuccess: (_result, { data }) => {
      track(`${data.lock ? "lock" : "unlock"}-objekt`);
      queryClient.setQueryData(targetAccountOptions.queryKey, (target) => {
        if (target === undefined) return target;
        const others = target.lockedObjekts.filter((id) => id !== tokenId);
        return {
          ...target,
          lockedObjekts: data.lock ? [...others, tokenId] : others,
        };
      });
    },
    onError: (error) => toast.error(formatError(error)),
  });

  return {
    isPending: mutation.isPending,
    toggle: () =>
      mutation.mutate({ data: { address, tokenId, lock: !isLocked } }),
  };
}
