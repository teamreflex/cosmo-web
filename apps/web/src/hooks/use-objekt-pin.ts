import { useProfileTarget } from "@/hooks/use-profile";
import { usePinsCache } from "@/hooks/use-profile-pins";
import { m } from "@/i18n/messages";
import { formatError } from "@/lib/client/errors";
import { $pinObjekt, $unpinObjekt } from "@/lib/functions/collection";
import { track } from "@/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";

export type PinTarget = {
  collectionId: string;
  tokenId: number;
  isPinned: boolean;
};

/**
 * Pin one of the profile's objekts to the top of its grid, or take it out of the pins.
 */
export function useToggleObjektPin({
  collectionId,
  tokenId,
  isPinned,
}: PinTarget) {
  const pins = usePinsCache();
  const address = useProfileTarget((target) => target.cosmo.address);
  const mutation = useMutation({
    mutationFn: async (pin: boolean) => {
      if (pin) {
        return await $pinObjekt({ data: { address, tokenId } });
      }
      await $unpinObjekt({ data: { address, tokenId } });
      return null;
    },
    onSuccess: (added) => {
      if (added === null) {
        track("unpin-objekt");
        pins.update((current) =>
          current.filter(
            (pin) =>
              pin.kind !== "objekt" || pin.objekt.objekt.tokenId !== tokenId,
          ),
        );
        toast.success(m.toast_unpinned({ collectionId }));
      } else {
        track("pin-objekt");
        pins.update((current) => [added, ...current]);
        toast.success(m.toast_pinned({ collectionId }));
      }
    },
    onError: (error) => toast.error(formatError(error)),
  });

  return {
    isPending: mutation.isPending,
    toggle: () => mutation.mutate(!isPinned),
  };
}
