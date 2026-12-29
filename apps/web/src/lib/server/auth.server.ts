import * as clientEnv from "@/lib/env/client";
import * as serverEnv from "@/lib/env/server";
import { baseUrl } from "@/lib/utils";
import { adminPluginOptions } from "@apollo/auth";
import { hasDeliverableEmail } from "@apollo/auth/guard";
import { activeMarketBan, marketBan } from "@apollo/auth/market-ban";
import * as authSchema from "@apollo/database/auth";
import { emailNotificationsSchema } from "@apollo/trades/notifications";
import { collectionDataSources, GRID_COLUMNS } from "@apollo/util";
import { apiKey } from "@better-auth/api-key";
import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { captureException } from "@sentry/bun";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { betterAuth } from "better-auth/minimal";
import { admin } from "better-auth/plugins/admin";
import { jwt } from "better-auth/plugins/jwt";
import { username } from "better-auth/plugins/username";
import { tanstackStartCookies } from "better-auth/tanstack-start";
import { createCipheriv, randomBytes } from "node:crypto";
import * as z from "zod";
import { type CurrentUser, EMAIL_REQUIRED_ERROR, type PublicUser } from "../universal/auth";
import { isExpectedError } from "../universal/errors/expected";
import { isRateLimitErrorCode } from "../universal/errors/rate-limit";
import { settingsSchema, updateUsernameSchema } from "../universal/schema/auth";
import { DEFAULT_CURRENCY } from "../universal/schema/currency";
import { db } from "./db";
import {
  sendEmailChangeConfirmation,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from "./mail.server";
import { consumeRateLimit } from "./rate-limit.server";
import { publishUserEvent } from "./user-events.server";

/**
 * Better Auth requires a `name` on email sign-up and checks only that it is a string.
 * The sign-up form sends the username, which is always shorter than this.
 */
const signUpNameSchema = z.object({ name: z.string().max(50) });

/**
 * Guards user fields that clients may not set directly on sign-up and update-user requests:
 * - `currency` needs an FX rate check that a synchronous field validator can't run.
 *   $updateSettings checks it and calls `auth.api.updateUser` directly, which has no `request`.
 * - `displayUsername` skips the username plugin's validation and uniqueness check, so it always
 *   mirrors the validated `username` instead.
 * - `discord` and `twitter` come only from the OAuth profile, so a handle on a profile belongs to
 *   an account the user signed in with.
 *   They stay `input: true` because Better Auth drops `input: false` fields from
 *   `mapProfileToUser` too.
 * - `name` is a core field, which Better Auth stores without running any validator.
 *   It comes from the OAuth profile or from email sign-up, where `signUpNameSchema` bounds it.
 */
function serverOnlyUserFields() {
  return {
    id: "server-only-user-fields",
    hooks: {
      before: [
        {
          matcher: (ctx) =>
            ctx.request !== undefined &&
            (ctx.path === "/update-user" || ctx.path === "/sign-up/email"),
          handler: createAuthMiddleware(async (ctx) => {
            delete ctx.body?.currency;
            delete ctx.body?.displayUsername;
            delete ctx.body?.discord;
            delete ctx.body?.twitter;
            if (ctx.path === "/update-user") {
              delete ctx.body?.name;
            } else if (!signUpNameSchema.safeParse(ctx.body).success) {
              throw APIError.from("BAD_REQUEST", {
                code: "INVALID_NAME",
                message: "Invalid name",
              });
            }
            // an invalid username is refused by the username plugin's own hook
            const parsed = updateUsernameSchema.safeParse(ctx.body);
            if (parsed.success && parsed.data.username !== undefined) {
              ctx.body.displayUsername = parsed.data.username;
            }
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}

/**
 * A refused OAuth sign-up or sign-in redirects to its error callback URL with
 * the `code` as `error`, which `/auth/error` explains.
 */
function refuseUndeliverableEmail(email: string) {
  if (!hasDeliverableEmail(email)) {
    throw APIError.from("BAD_REQUEST", {
      code: EMAIL_REQUIRED_ERROR,
      message: "A deliverable email address is required",
    });
  }
}

/**
 * `consumeRateLimit()` for a Better Auth hook. A spent window is refused as a
 * 429 `APIError`, which `getAuthErrorMessage()` maps to the rate limit
 * message. A store failure refuses the request too, and is
 * reported here because Better Auth answers it with a bare 500.
 */
async function consumeAuthRateLimit(options: Parameters<typeof consumeRateLimit>[0]) {
  try {
    await consumeRateLimit(options);
  } catch (error) {
    if (isExpectedError(error) && isRateLimitErrorCode(error.message)) {
      throw APIError.from("TOO_MANY_REQUESTS", {
        code: error.message,
        message: "Too many requests",
      });
    }
    captureException(error);
    throw error;
  }
}

/**
 * Better Auth server instance.
 */
export const auth = betterAuth({
  telemetry: { enabled: false },
  appName: clientEnv.env.VITE_APP_NAME,
  secret: serverEnv.env.BETTER_AUTH_SECRET,
  baseURL: baseUrl(),
  trustedOrigins: [baseUrl()],
  onAPIError: { errorURL: "/auth/error" },
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: authSchema,
    transaction: true,
  }),
  plugins: [
    username({
      minUsernameLength: 3,
      maxUsernameLength: 20,
      usernameValidator: (str) => {
        return /^[a-zA-Z0-9]+$/.test(str);
      },
    }),
    apiKey({
      enableSessionForAPIKeys: false,
      rateLimit: { enabled: false },
      // prefix is concatenated raw, so include the separator
      defaultPrefix: "apollo_",
      // `start` (shown in the admin table) keeps the prefix + a few key chars
      startingCharactersConfig: { charactersLength: 13 },
    }),
    admin(adminPluginOptions),
    marketBan(),
    /**
     * Issues the short-lived tokens apps/chat verifies against /api/auth/jwks.
     * They carry only the user (`sub`) and session (`sid`) ids; chat reads the
     * session, ban and role from the database itself.
     */
    jwt({
      disableSettingJwtHeader: true,
      jwks: { keyPairConfig: { alg: "EdDSA", crv: "Ed25519" } },
      jwt: {
        issuer: baseUrl(),
        audience: clientEnv.env.VITE_CHAT_URL
          ? new URL(clientEnv.env.VITE_CHAT_URL).origin
          : baseUrl(),
        // a number would be read as an absolute exp
        expirationTime: `${serverEnv.env.CHAT_TOKEN_LIFETIME_SECONDS}s`,
        definePayload: ({ session }) => ({ sid: session.id }),
      },
    }),
    serverOnlyUserFields(),
    tanstackStartCookies(),
  ],

  session: {
    freshAge: 0,
  },

  /**
   * Enable email verification.
   */
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    /**
     * Every verification mail passes through here: sign-up, a resend, a
     * change of address and each use of a change confirmation link, which
     * stays valid for an hour. Past an address's budget the mail is skipped
     * without failing the caller, so sign-up and link clicks still succeed
     * and nothing reveals whether the address is known. A store failure is
     * reported and sends nothing.
     */
    sendVerificationEmail: async ({ user, url, token }) => {
      try {
        await consumeRateLimit({
          key: `verification-recipient:${user.email.toLowerCase()}`,
          limit: 10,
          window: "1 hour",
        });
      } catch (error) {
        if (!(isExpectedError(error) && isRateLimitErrorCode(error.message))) {
          captureException(error);
        }
        return;
      }
      await sendVerificationEmail({
        to: user.email,
        url: url,
        token: token,
      });
    },
  },

  /**
   * Enable email and password authentication.
   */
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    requireEmailVerification: false,
    minPasswordLength: 8,
    maxPasswordLength: 32,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url, token }) => {
      await sendPasswordResetEmail({
        to: user.email,
        url: url,
        token: token,
      });
    },
  },

  databaseHooks: {
    /**
     * Twitter gives an account with no confirmed email a placeholder
     * address. Refusing that write turns the sign-up away, and through
     * `overrideUserInfoOnSignIn` refuses the sign-in of an older account that
     * still holds a username until its Twitter email is confirmed.
     *
     * Nothing reads `image`, which Better Auth takes at any length from a client and from a
     * provider's profile, so every write stores null.
     */
    user: {
      create: {
        async before(user) {
          refuseUndeliverableEmail(user.email);
          return { data: { image: null } };
        },
      },
      update: {
        async before(user) {
          if (user.email !== undefined) {
            refuseUndeliverableEmail(user.email);
          }
          return { data: { image: null } };
        },
      },
    },
    session: {
      delete: {
        /**
         * Tells apps/chat to close the user's sockets whenever a live session
         * ends: sign-out, revoked sessions, a password change or reset and a
         * ban. An expired row is skipped, since chat refuses its session
         * anyway. A Redis failure is reported rather than thrown, because the
         * session is already gone and the chat token's lifetime bounds any
         * open stream.
         */
        async after(session) {
          if (session.expiresAt > new Date()) {
            await publishUserEvent({
              type: "disconnect",
              userId: session.userId,
            }).catch(captureException);
          }
        },
      },
    },
    /**
     * Encrypt OAuth access and refresh tokens.
     */
    account: {
      create: {
        async before(account) {
          const withEncryptedTokens = { ...account };
          if (account.accessToken) {
            const encryptedAccessToken = encryptToken(
              account.accessToken,
              serverEnv.env.BETTER_AUTH_SECRET,
            );
            withEncryptedTokens.accessToken = encryptedAccessToken;
          }
          if (account.refreshToken) {
            const encryptedRefreshToken = encryptToken(
              account.refreshToken,
              serverEnv.env.BETTER_AUTH_SECRET,
            );
            withEncryptedTokens.refreshToken = encryptedRefreshToken;
          }
          return {
            data: withEncryptedTokens,
          };
        },
      },
      update: {
        /**
         * Hooks only receive the update payload: most codepaths (repeat
         * OAuth sign-in, password changes) omit `id` and carry fresh
         * plaintext tokens from the provider. The token-refresh route
         * spreads the full row, where an unrotated token is the stored
         * ciphertext — leave those as-is and encrypt everything else.
         */
        async before(account) {
          const existing = account.id
            ? await db.query.account.findFirst({
                where: { id: account.id },
              })
            : undefined;

          const withEncryptedTokens = { ...account };

          if (account.accessToken && account.accessToken !== existing?.accessToken) {
            withEncryptedTokens.accessToken = encryptToken(
              account.accessToken,
              serverEnv.env.BETTER_AUTH_SECRET,
            );
          }

          if (account.refreshToken && account.refreshToken !== existing?.refreshToken) {
            withEncryptedTokens.refreshToken = encryptToken(
              account.refreshToken,
              serverEnv.env.BETTER_AUTH_SECRET,
            );
          }

          return {
            data: withEncryptedTokens,
          };
        },
      },
    },
  },

  /**
   * Hooks to modify the context.
   */
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      /**
       * administered by admins only; prevent public usage of the routes
       */
      if (ctx.path?.startsWith("/api-key/") && (ctx.request || ctx.headers)) {
        throw new APIError("NOT_FOUND");
      }

      /**
       * Staff change accounts through server functions, which call the admin
       * plugin with the request's headers so it can read their session. Only
       * router calls carry `ctx.request`, so testing it alone (unlike the
       * api-key block) keeps those calls working.
       */
      if (ctx.path?.startsWith("/admin/") && ctx.request) {
        throw new APIError("NOT_FOUND");
      }

      /**
       * Better Auth's own limit on these routes counts per IP, so signed-in
       * calls count per account as well. Signed-out calls are left to the
       * endpoint, and to the per-recipient cap in `sendVerificationEmail`.
       */
      if (
        ctx.request &&
        (ctx.path === "/change-email" || ctx.path === "/send-verification-email")
      ) {
        const session = await getSessionFromCtx(ctx);
        if (session) {
          await consumeAuthRateLimit({
            key: `${ctx.path === "/change-email" ? "change-email" : "verification-email"}:${session.user.id}`,
            limit: 5,
            window: "1 hour",
          });
        }
      }
    }),
  },

  /**
   * `overrideUserInfoOnSignIn` also writes the provider's email and
   * `emailVerified` onto the user, which decide account protection.
   */
  socialProviders: {
    discord: {
      enabled: true,
      clientId: serverEnv.env.DISCORD_CLIENT_ID,
      clientSecret: serverEnv.env.DISCORD_CLIENT_SECRET,
      redirectURI: `${baseUrl()}/api/auth/callback/discord`,
      overrideUserInfoOnSignIn: true,
      mapProfileToUser: (profile) => {
        return {
          discord: profile.username,
        };
      },
    },
    twitter: {
      enabled: true,
      clientId: serverEnv.env.TWITTER_CLIENT_ID,
      clientSecret: serverEnv.env.TWITTER_CLIENT_SECRET,
      redirectURI: `${baseUrl()}/api/auth/callback/twitter`,
      overrideUserInfoOnSignIn: true,
      mapProfileToUser: (profile) => {
        return {
          twitter: profile.data.username,
        };
      },
    },
  },
  advanced: {
    // session lookups read the user in the same query; see docs/auth.md
    database: { joins: true },
    ipAddress: {
      ipAddressHeaders: ["cf-connecting-ip"],
    },
    cookiePrefix: "apollo",
  },
  user: {
    changeEmail: {
      enabled: true,
      // a verified user confirms from their current address first
      sendChangeEmailConfirmation: async ({ user, newEmail, url, token }) => {
        await sendEmailChangeConfirmation({
          to: user.email,
          url: url,
          token: token,
          newEmail: newEmail,
        });
      },
    },
    additionalFields: {
      gridColumns: {
        type: "number",
        required: false,
        defaultValue: GRID_COLUMNS,
        input: true,
        returned: true,
        // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- zod's field accessor
        validator: { input: settingsSchema.shape.gridColumns },
      },
      collectionMode: {
        type: "string",
        required: false,
        defaultValue: "blockchain",
        input: true,
        returned: true,
        // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- zod's field accessor
        validator: { input: settingsSchema.shape.collectionMode },
      },
      currency: {
        type: "string",
        required: false,
        defaultValue: DEFAULT_CURRENCY,
        input: true,
        returned: true,
        // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- zod's field accessor
        validator: { input: settingsSchema.shape.currency },
      },
      // clients may write it directly, so the validator admits only defined bits
      emailNotifications: {
        type: "number",
        required: false,
        defaultValue: 0,
        input: true,
        returned: true,
        validator: { input: emailNotificationsSchema },
      },
      // filled only from the OAuth profile; see `serverOnlyUserFields()`
      discord: {
        type: "string",
        required: false,
        defaultValue: null,
        input: true,
        returned: true,
      },
      twitter: {
        type: "string",
        required: false,
        defaultValue: null,
        input: true,
        returned: true,
      },
      showSocials: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: true,
        returned: true,
      },
      // written only by the profile picture server functions, through Drizzle
      avatar: {
        type: "string",
        required: false,
        input: false,
        returned: true,
      },
    },
  },
  account: {
    accountLinking: {
      enabled: true,
      allowDifferentEmails: true,
    },
  },
});

// should not be used in client code
export type ServerUser = (typeof auth.$Infer.Session)["user"];

const ALGORITHM = "aes-256-gcm";
const AUTH_TAG_LENGTH = 16;
const IV_LENGTH = 12;

/**
 * Encrypt a token.
 */
function encryptToken(token: string, key: string) {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, Buffer.from(key, "hex"), iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });

  const encryptedToken = Buffer.concat([cipher.update(token), cipher.final()]);

  // concatenate the iv, encrypted text and auth tag
  return Buffer.concat([iv, encryptedToken, cipher.getAuthTag()]).toString("base64");
}

// a stored mode outside the enum reads as the column's default
const collectionModeSchema = z.enum(collectionDataSources).catch("blockchain");

/**
 * The columns toPublicUser() reads, for a relational query.
 */
export const publicUserColumns = {
  id: true,
  displayUsername: true,
  avatar: true,
  gridColumns: true,
  collectionMode: true,
  discord: true,
  twitter: true,
  showSocials: true,
} as const;

type PublicUserFields = Pick<ServerUser, keyof typeof publicUserColumns>;

/**
 * Safely convert a user object for public use.
 */
export function toPublicUser(user: undefined): undefined;
export function toPublicUser(user: PublicUserFields): PublicUser;
export function toPublicUser(user?: PublicUserFields): PublicUser | undefined;
export function toPublicUser(user: PublicUserFields | undefined): PublicUser | undefined {
  if (!user) {
    return undefined;
  }

  // SAFETY: PublicUser is brand-typed; a cast is the only constructor
  return {
    id: user.id,
    username: user.displayUsername ?? undefined,
    avatar: user.avatar ?? null,
    gridColumns: user.gridColumns ?? GRID_COLUMNS,
    collectionMode: collectionModeSchema.parse(user.collectionMode),
    social: {
      discord: user.showSocials ? (user.discord ?? undefined) : undefined,
      twitter: user.showSocials ? (user.twitter ?? undefined) : undefined,
    },
    showSocials: user.showSocials ?? false,
  } as PublicUser;
}

/**
 * Convert the signed-in user for their own account payload.
 */
export function toCurrentUser(user: ServerUser): CurrentUser {
  return {
    ...toPublicUser(user),
    currency: user.currency ?? DEFAULT_CURRENCY,
    emailNotifications: user.emailNotifications ?? 0,
    marketBan: activeMarketBan({
      marketBannedAt: user.marketBannedAt ?? null,
      marketBanExpires: user.marketBanExpires ?? null,
    }),
  };
}
