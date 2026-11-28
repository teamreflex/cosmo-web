import { useProfileTarget } from "./use-profile";
import { useOwnsAccount } from "./use-user-state";

/**
 * Whether the profile on screen is one of the viewer's own accounts.
 */
export function useAuthenticated() {
  return useOwnsAccount(useProfileTarget((target) => target.cosmo.address));
}
