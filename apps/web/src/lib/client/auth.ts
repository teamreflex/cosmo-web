import { m } from "@/i18n/messages";
import { baseUrl } from "@/lib/utils";
import { inferAdditionalFields, jwtClient, usernameClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import type { auth } from "../server/auth.server";

/**
 * Better Auth client instance.
 */
export const authClient = createAuthClient({
  baseURL: baseUrl(),
  plugins: [usernameClient(), inferAdditionalFields<typeof auth>(), jwtClient()],
});

/**
 * Where a verification or email change link leads once opened. It goes on to the home page, or
 * says why the link can't be used.
 */
export const VERIFY_EMAIL_CALLBACK_URL = "/auth/error?flow=verify-email";

type ErrorInput = {
  code?: string | undefined;
  message?: string | undefined;
  status?: number | undefined;
};

/**
 * Provides error messages for Better Auth errors.
 */
export function getAuthErrorMessage(error: ErrorInput) {
  // Better Auth's own per-IP limiter answers 429 with no code
  if (error.status === 429) {
    return m.error_rate_limited();
  }
  if (error.code) {
    switch (error.code) {
      case "USERNAME_IS_ALREADY_TAKEN":
        return m.auth_error_username_taken();
      case "USER_ALREADY_EXISTS":
        return m.auth_error_email_exists();
      case "BANNED_USER":
        return m.auth_error_banned();
      default:
        return error.message ?? m.auth_error_unknown();
    }
  }
  return error.message ?? m.auth_error_unknown();
}
