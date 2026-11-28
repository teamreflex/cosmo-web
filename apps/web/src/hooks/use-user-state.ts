import { currentAccountQuery } from "@/lib/queries/core";
import { holdsAddress } from "@/lib/universal/cosmo-accounts";
import { useSuspenseQuery } from "@tanstack/react-query";

/**
 * The viewer's user and linked COSMO account, both undefined when signed out.
 * It suspends unless the route's loader awaited `currentAccountQuery`, and
 * re-renders its caller only when one of the two changes.
 */
export function useUserState() {
  const { data } = useSuspenseQuery({
    ...currentAccountQuery,
    select: (account) => ({ user: account?.user, cosmo: account?.cosmo }),
  });
  return data;
}

/**
 * The viewer's objekt lists, empty when signed out. It suspends and
 * re-renders by the same rules as `useUserState()`.
 */
export function useObjektLists() {
  const { data } = useSuspenseQuery({
    ...currentAccountQuery,
    select: (account) => account?.objektLists ?? [],
  });
  return data;
}

/**
 * Whether the address is one of the viewer's linked COSMO accounts, so its
 * profile is their own. It suspends and re-renders by the same rules as
 * `useUserState()`.
 */
export function useOwnsAccount(address: string | undefined) {
  const { data } = useSuspenseQuery({
    ...currentAccountQuery,
    select: (account) => holdsAddress(account?.cosmoAccounts ?? [], address),
  });
  return data;
}

/**
 * Whether the viewer links more than one COSMO account, so a trade names
 * which of them their side runs from. It suspends and re-renders by the same
 * rules as `useUserState()`.
 */
export function useLinksSeveral() {
  const { data } = useSuspenseQuery({
    ...currentAccountQuery,
    select: (account) => (account?.cosmoAccounts.length ?? 0) > 1,
  });
  return data;
}
