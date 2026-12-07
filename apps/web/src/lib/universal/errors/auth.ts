export const authErrorCodes = [
  "not_signed_in",
  "cosmo_not_linked",
  "cosmo_not_held",
  "cosmo_maintenance",
  "forbidden",
  "EXPIRED",
  "INVALID",
  "NOT_FOUND",
  "api_key_not_found",
  "user_not_found",
  "protected_user",
  "self_ban",
  "self_demotion",
  "ban_trade_party",
] as const;

export type AuthErrorCode = (typeof authErrorCodes)[number];

/**
 * Narrows an arbitrary string to a known auth/session error code.
 */
export function isAuthErrorCode(value: string): value is AuthErrorCode {
  return authErrorCodes.some((code) => code === value);
}
