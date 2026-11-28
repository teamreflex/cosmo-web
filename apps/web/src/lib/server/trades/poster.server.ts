import { isBanActive } from "@apollo/auth/guard";
import { isEqual } from "@apollo/util";

/**
 * The address as stored when one of the user's links holds it, else
 * undefined.
 */
export function heldAddress(
  links: readonly { address: string }[],
  address: string,
) {
  return links.find((link) => isEqual(link.address, address))?.address;
}

/**
 * The relational `with` that loads every COSMO link of a poster or claimer
 * with their user row.
 */
export const partyLinksColumns = {
  columns: { address: true },
} as const;

/**
 * Whether the poster's account stops the listing from being claimed at
 * all: the poster is gone (null) or banned, or none of their COSMO links
 * (`cosmoAccounts`, read with partyLinksColumns) holds `fromAddress`. The
 * listing page disables Accept on the same verdict that refuses the claim,
 * and on too few free objekts (listingStop()).
 */
export function posterBlocked(
  poster: {
    banned: boolean;
    banExpires: Date | null;
    cosmoAccounts: readonly { address: string }[];
  } | null,
  fromAddress: string,
  now = new Date(),
) {
  return (
    poster === null ||
    isBanActive(poster, now) ||
    heldAddress(poster.cosmoAccounts, fromAddress) === undefined
  );
}
