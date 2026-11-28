import { m } from "@/i18n/messages";
import {
  type AuthErrorCode,
  isAuthErrorCode,
} from "@/lib/universal/errors/auth";

/**
 * A write named one of the viewer's accounts that they no longer link, as
 * one unlinked in another tab, while they still link others.
 */
export function isAccountNotHeld(error: Error) {
  return error.message === ("cosmo_not_held" satisfies AuthErrorCode);
}

/**
 * Maps an auth/session error code to a localized message, or null when the
 * code is not a known auth error code.
 */
export function formatAuthError(code: string): string | null {
  if (!isAuthErrorCode(code)) {
    return null;
  }

  switch (code) {
    case "not_signed_in":
      return m.auth_error_not_signed_in();
    case "cosmo_not_linked":
      return m.auth_error_cosmo_required();
    case "cosmo_not_held":
      return m.auth_error_cosmo_not_held();
    case "forbidden":
      return m.auth_error_forbidden();
    case "EXPIRED":
      return m.link_cosmo_error_expired();
    case "INVALID":
      return m.link_cosmo_error_invalid();
    case "NOT_FOUND":
      return m.auth_error_verification_not_found();
    case "api_key_not_found":
      return m.auth_error_api_key_not_found();
    case "user_not_found":
      return m.auth_error_user_not_found();
    case "protected_user":
      return m.auth_error_protected_user();
    case "self_ban":
      return m.auth_error_ban_self();
    case "self_demotion":
      return m.auth_error_demote_self();
    case "ban_trade_party":
      return m.auth_error_ban_trade_party();
    default:
      code satisfies never;
      return null;
  }
}
