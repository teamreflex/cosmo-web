import { auth, toCurrentUser } from "@/lib/server/auth.server";
import { clearBinderPinCache, clearOwnerPinCaches } from "@/lib/server/binders.server";
import {
  checkCosmoUnlink,
  getCosmoLinks,
  linkVerifiedAccount,
  refuseLinkCode,
  setPrimaryCosmo,
  unlinkCosmo,
} from "@/lib/server/cosmo-accounts.server";
import { db } from "@/lib/server/db";
import { getCosmoKey } from "@/lib/server/encryption.server";
import { authenticatedMiddleware } from "@/lib/server/middlewares";
import { assertSupportedCurrency } from "@/lib/server/objekts/fx.server";
import { getProxiedToken } from "@/lib/server/proxied-token.server";
import { consumeRateLimit } from "@/lib/server/rate-limit.server";
import { getRequestSignal } from "@/lib/server/request.server";
import { publishTradeUpdates } from "@/lib/server/trade-events.server";
import {
  clearVerification,
  getVerification,
  storeVerification,
} from "@/lib/server/verification-codes.server";
import {
  MAX_COSMO_LINKS,
  type UnlinkCheck,
  type UnlinkResult,
} from "@/lib/universal/cosmo-accounts";
import { ExpectedError } from "@/lib/universal/errors/expected";
import { settingsSchema } from "@/lib/universal/schema/auth";
import {
  cosmoAddressSchema,
  generateVerificationCodeSchema,
  verifyCosmoBioSchema,
} from "@/lib/universal/schema/cosmo";
import { runCosmo } from "@apollo/cosmo/runtime";
import { fetchUserProfile } from "@apollo/cosmo/server/user";
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";

/**
 * Updates the user's settings.
 */
export const $updateSettings = createServerFn({ method: "POST" })
  .middleware([authenticatedMiddleware])
  .validator(settingsSchema)
  .handler(async ({ data, context }) => {
    // a stored code that lost its rate mustn't block saving other settings
    if (data.currency !== context.session.user.currency) {
      await assertSupportedCurrency(data.currency);
    }
    await auth.api.updateUser({
      headers: getRequestHeaders(),
      body: {
        gridColumns: data.gridColumns,
        collectionMode: data.collectionMode,
        currency: data.currency,
      },
    });
  });

/**
 * Generate a verification code for linking a COSMO account via bio. Refuses
 * early when the picked address is linked, to the caller or to someone else,
 * or the caller is at the link cap; the checks after the bio in
 * `$verifyCosmoBio` are the authoritative ones.
 */
export const $generateVerificationCode = createServerFn({ method: "POST" })
  .middleware([authenticatedMiddleware])
  .validator(generateVerificationCodeSchema)
  .handler(async ({ data, context }) => {
    const userId = context.session.user.id;
    await consumeRateLimit({
      key: `cosmo-link-code:${userId}`,
      limit: 10,
      window: "1 hour",
    });

    await refuseLinkCode(userId, data.address);

    /**
     * Counted per COSMO account too, since one person can hold many Apollo
     * accounts. Callers refused above never spend it.
     */
    await consumeRateLimit({
      key: `cosmo-link-target:${data.userId}`,
      limit: 30,
      window: "1 hour",
    });

    const code = await storeVerification(userId, {
      userId: data.userId,
      artistId: data.artistId,
    });

    return { code };
  });

/**
 * Verify a COSMO account by checking the user's bio contains the verification code.
 */
export const $verifyCosmoBio = createServerFn({ method: "POST" })
  .middleware([authenticatedMiddleware])
  .validator(verifyCosmoBioSchema)
  .handler(async ({ data, context }) => {
    const userId = context.session.user.id;
    await consumeRateLimit({
      key: `cosmo-link-verify:${userId}`,
      limit: 10,
      window: "10 minutes",
    });

    // the cap is checked again under the lock; this one saves the COSMO request
    if ((await getCosmoLinks(db, userId)).length >= MAX_COSMO_LINKS) {
      throw new ExpectedError("cosmo_link_limit");
    }

    // get the stored verification data
    const stored = await getVerification(userId);
    if (!stored) {
      throw new ExpectedError("EXPIRED");
    }

    // validate the code matches what was stored
    if (stored.code !== data.code) {
      throw new ExpectedError("INVALID");
    }

    // fetch the user's profile from cosmo
    const signal = getRequestSignal();
    const [{ accessToken }, key] = await Promise.all([getProxiedToken(signal), getCosmoKey()]);
    const profile = await runCosmo(
      fetchUserProfile(accessToken, key, stored.userId, stored.artistId),
      signal,
    );

    // check if the bio contains the verification code
    if (!profile.statusMessage?.toLowerCase().includes(data.code.toLowerCase())) {
      throw new ExpectedError("NOT_FOUND");
    }

    const linked = await linkVerifiedAccount(userId, {
      address: profile.address,
      username: profile.nickname,
      cosmoId: profile.id,
    });

    // linking deleted any pins left at the address
    await clearBinderPinCache(linked);
    await clearVerification(userId);
  });

/**
 * Whether the caller may unlink one of their COSMO accounts, or what blocks it.
 * A market-banned caller is refused before anything that blocks it is listed.
 * Read without a lock; `$unlinkCosmo` checks again under it.
 */
export const $checkCosmoUnlink = createServerFn({ method: "GET" })
  .middleware([authenticatedMiddleware])
  .validator(cosmoAddressSchema)
  .handler(async ({ data, context }): Promise<UnlinkCheck> => {
    const { user } = context.session;
    if (toCurrentUser(user).marketBan !== null) {
      throw new ExpectedError("cosmo_unlink_banned");
    }

    const { check } = await checkCosmoUnlink(db, user.id, data.address);
    return check;
  });

/**
 * Unlink one of the caller's COSMO accounts, unless live trades or open
 * listings at its address block it.
 */
export const $unlinkCosmo = createServerFn({ method: "POST" })
  .middleware([authenticatedMiddleware])
  .validator(cosmoAddressSchema)
  .handler(async ({ data, context }): Promise<UnlinkResult> => {
    const userId = context.session.user.id;
    await consumeRateLimit({
      key: `cosmo-unlink:${userId}`,
      limit: 10,
      window: "1 hour",
    });

    const result = await unlinkCosmo(userId, data.address);
    if (result.status === "blocked") {
      return result;
    }

    // the unlink took entries out of binders the user's other profiles may pin
    await clearBinderPinCache(result.link);
    await clearOwnerPinCaches(await getCosmoLinks(db, userId));
    await publishTradeUpdates(result.endedOfferIds);
    return { status: "unlinked" };
  });

/**
 * Make one of the caller's COSMO accounts their primary, the one that names
 * them across Apollo.
 */
export const $setPrimaryCosmo = createServerFn({ method: "POST" })
  .middleware([authenticatedMiddleware])
  .validator(cosmoAddressSchema)
  .handler(async ({ data, context }) => {
    const userId = context.session.user.id;
    await consumeRateLimit({
      key: `cosmo-primary:${userId}`,
      limit: 10,
      window: "10 minutes",
    });

    await setPrimaryCosmo(userId, data.address);
  });
