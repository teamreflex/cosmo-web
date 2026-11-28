export const accountErrorCodes = [
  "account_linked_elsewhere",
  "cosmo_already_linked",
  "cosmo_account_banned",
  "cosmo_link_limit",
  "cosmo_primary_unlink",
  "cosmo_unlink_banned",
  "cosmo_unlink_offer_arrived",
  "account_deletion_link_invalid",
  "account_deletion_no_email",
  "account_deletion_banned",
  "account_deletion_email_required",
  "account_deletion_session_stale",
  "avatar_source_unavailable",
] as const;

export type AccountErrorCode = (typeof accountErrorCodes)[number];

/**
 * Narrows an arbitrary string to a known account error code.
 */
export function isAccountErrorCode(value: string): value is AccountErrorCode {
  return accountErrorCodes.some((code) => code === value);
}
