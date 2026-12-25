import { tradingRefusal } from "@apollo/auth/market-ban";
import type { TradingState } from "@apollo/auth/market-ban";
import { isEqual } from "@apollo/util";
import { holdsAddress } from "../../universal/cosmo-accounts";
import type { AuthErrorCode } from "../../universal/errors/auth";

/**
 * The one of the user's links that holds the address, else undefined.
 */
export function heldLink<T extends { address: string }>(links: readonly T[], address: string) {
  return links.find((link) => isEqual(link.address, address));
}

/**
 * The address as stored when one of the user's links holds it, else
 * undefined.
 */
export function heldAddress(links: readonly { address: string }[], address: string) {
  return heldLink(links, address)?.address;
}

/**
 * Why a user can't act as an address none of their `links` holds:
 * `cosmo_not_held` while they link others, as after unlinking it in another
 * tab, else `cosmo_not_linked`.
 */
export function unheldRefusal(
  links: readonly { address: string }[],
): Extract<AuthErrorCode, "cosmo_not_linked" | "cosmo_not_held"> {
  return links.length === 0 ? "cosmo_not_linked" : "cosmo_not_held";
}

/**
 * The relational `with` that loads every COSMO link of a poster or claimer
 * with their user row.
 */
export const partyLinksColumns = {
  columns: { address: true },
} as const;

/**
 * Whether the poster's account stops the listing from being claimed at all: the poster is gone
 * (null) or banned, from the app or the market, or none of their COSMO links (`cosmoAccounts`, read
 * with partyLinksColumns) holds `fromAddress`.
 * The listing page disables Accept on the same verdict that refuses the claim, and on too few free
 * objekts (listingStop()).
 */
export function posterBlocked(
  poster: (TradingState & { cosmoAccounts: readonly { address: string }[] }) | null,
  fromAddress: string,
  now = new Date(),
) {
  return (
    poster === null ||
    tradingRefusal(poster, now) !== null ||
    !holdsAddress(poster.cosmoAccounts, fromAddress)
  );
}

/**
 * The refusal $acceptOffer gives a poster whose account stops their listing
 * (posterBlocked()), as unheldRefusal() names it, or null when it doesn't.
 */
export function posterRefusal(poster: Parameters<typeof posterBlocked>[0], fromAddress: string) {
  return posterBlocked(poster, fromAddress) ? unheldRefusal(poster?.cosmoAccounts ?? []) : null;
}
