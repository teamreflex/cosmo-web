import { parseEmailDomains } from "@apollo/auth/guard";
import { createEnv } from "@t3-oss/env-core";
import * as z from "zod";

export const env = createEnv({
  server: {
    // postgres database
    DATABASE_URL: z.url(),
    DATABASE_URL_UNPOOLED: z.url(),
    // indexer database
    INDEXER_DATABASE_URL: z.url(),
    // redis
    REDIS_URL: z.url(),
    // better auth
    // 64 hex characters: the AES-256-GCM key for OAuth tokens at rest
    BETTER_AUTH_SECRET: z.string().regex(/^[0-9a-fA-F]{64}$/),
    // comma-separated email domains; accounts with a verified email on one can't be banned, unbanned or re-roled
    PROTECTED_EMAIL_DOMAINS: z.string().optional().transform(parseEmailDomains),
    // lifetime of the chat tokens /api/auth/token issues, in seconds
    CHAT_TOKEN_LIFETIME_SECONDS: z.coerce
      .number()
      .int()
      .min(30)
      .max(900)
      .default(300),
    // discord oauth
    DISCORD_CLIENT_ID: z.string().min(1),
    DISCORD_CLIENT_SECRET: z.string().min(1),
    // staff channel webhook that hears about newly opened trade disputes; unset sends nothing
    DISCORD_DISPUTE_WEBHOOK_URL: z.url().optional(),
    // twitter oauth
    TWITTER_CLIENT_ID: z.string().min(1),
    TWITTER_CLIENT_SECRET: z.string().min(1),
    // aws ses
    MAIL_SES_REGION: z.string().min(1),
    MAIL_SES_FROM: z.string().min(1),
    MAIL_SES_ACCESS_KEY: z.string().min(1),
    MAIL_SES_SECRET_KEY: z.string().min(1),
    MAIL_SES_ENDPOINT: z.url().optional(),
    // browserless cdp
    COSMO_RECAPTCHA_KEY: z.string().min(1),
    COSMO_KEY: z.string().min(1),
    // true while COSMO is down for maintenance: nothing COSMO returns is written to accounts, and no listing, offer or trade starts
    COSMO_MAINTENANCE: z.stringbool().default(false),
    CDP_ENDPOINT: z.string().min(1),
    // spotify api
    SPOTIFY_CLIENT_ID: z.string().min(1),
    SPOTIFY_CLIENT_SECRET: z.string().min(1),
    // cloudflare r2
    R2_ENDPOINT: z.url(),
    R2_BUCKET: z.string().min(1),
    R2_ACCESS_KEY: z.string().min(1),
    R2_SECRET_KEY: z.string().min(1),
    // sentry
    SENTRY_AUTH_TOKEN: z.string().min(1).optional(),
    SENTRY_ORG: z.string().min(1).optional(),
    SENTRY_PROJECT: z.string().min(1).optional(),
  },
  runtimeEnv: {
    DATABASE_URL: process.env.DATABASE_URL,
    DATABASE_URL_UNPOOLED: process.env.DATABASE_URL_UNPOOLED,
    INDEXER_DATABASE_URL: process.env.INDEXER_DATABASE_URL,
    REDIS_URL: process.env.REDIS_URL,
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    PROTECTED_EMAIL_DOMAINS: process.env.PROTECTED_EMAIL_DOMAINS,
    CHAT_TOKEN_LIFETIME_SECONDS: process.env.CHAT_TOKEN_LIFETIME_SECONDS,
    DISCORD_CLIENT_ID: process.env.DISCORD_CLIENT_ID,
    DISCORD_CLIENT_SECRET: process.env.DISCORD_CLIENT_SECRET,
    DISCORD_DISPUTE_WEBHOOK_URL: process.env.DISCORD_DISPUTE_WEBHOOK_URL,
    TWITTER_CLIENT_ID: process.env.TWITTER_CLIENT_ID,
    TWITTER_CLIENT_SECRET: process.env.TWITTER_CLIENT_SECRET,
    MAIL_SES_REGION: process.env.MAIL_SES_REGION,
    MAIL_SES_FROM: process.env.MAIL_SES_FROM,
    MAIL_SES_ACCESS_KEY: process.env.MAIL_SES_ACCESS_KEY,
    MAIL_SES_SECRET_KEY: process.env.MAIL_SES_SECRET_KEY,
    MAIL_SES_ENDPOINT: process.env.MAIL_SES_ENDPOINT,
    COSMO_RECAPTCHA_KEY: process.env.COSMO_RECAPTCHA_KEY,
    COSMO_KEY: process.env.COSMO_KEY,
    COSMO_MAINTENANCE: process.env.COSMO_MAINTENANCE,
    CDP_ENDPOINT: process.env.CDP_ENDPOINT,
    SPOTIFY_CLIENT_ID: process.env.SPOTIFY_CLIENT_ID,
    SPOTIFY_CLIENT_SECRET: process.env.SPOTIFY_CLIENT_SECRET,
    R2_ENDPOINT: process.env.R2_ENDPOINT,
    R2_BUCKET: process.env.R2_BUCKET,
    R2_ACCESS_KEY: process.env.R2_ACCESS_KEY,
    R2_SECRET_KEY: process.env.R2_SECRET_KEY,
    SENTRY_AUTH_TOKEN: process.env.SENTRY_AUTH_TOKEN,
    SENTRY_ORG: process.env.SENTRY_ORG,
    SENTRY_PROJECT: process.env.SENTRY_PROJECT,
  },
  emptyStringAsUndefined: true,
});
