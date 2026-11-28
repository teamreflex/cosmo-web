import { toCurrentUser } from "@/lib/server/auth.server";
import { remember } from "@/lib/server/cache.server";
import { fetchCookie, putCookie } from "@/lib/server/cookies.server";
import {
  fetchFullAccount,
  linkedCosmoQuery,
  toPublicCosmo,
} from "@/lib/server/cosmo-accounts.server";
import { db } from "@/lib/server/db";
import { authMiddleware } from "@/lib/server/middlewares";
import {
  fetchUniqueClasses,
  fetchUniqueCollections,
  fetchUniqueSeasons,
} from "@/lib/server/objekts/filter-data.server";
import { getRequestSignal } from "@/lib/server/request.server";
import type { CurrentUser } from "@/lib/universal/auth";
import type {
  FullAccount,
  LinkedCosmo,
  PublicCosmo,
} from "@/lib/universal/cosmo-accounts";
import { selectedArtistsSchema } from "@/lib/universal/schema/cosmo";
import type { Role } from "@apollo/auth";
import { validArtists } from "@apollo/cosmo/types/common";
import type { ObjektList } from "@apollo/database/web/types";
import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import * as z from "zod";

export const FILTER_DATA_CACHE_KEY = "filter-data";

/**
 * Fetch all unique collections, seasons, and classes.
 * Cached for 4 hours.
 */
export const $fetchFilterData = createServerFn({ method: "GET" }).handler(() =>
  remember(FILTER_DATA_CACHE_KEY, 60 * 60 * 4, async () => {
    return {
      collections: await fetchUniqueCollections(),
      seasons: await fetchUniqueSeasons(),
      classes: await fetchUniqueClasses(),
    };
  }),
);

export type GetAccount = {
  user: CurrentUser;
  role: Role;
  // the primary link
  cosmo: PublicCosmo | undefined;
  // every link, primary first
  cosmoAccounts: LinkedCosmo[];
  objektLists: ObjektList[];
  // USD-per-unit rate of the user's display currency, null when unrecorded
  fxRateToUsd: number | null;
};

/**
 * Fetch current user account.
 */
export const $fetchCurrentAccount = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context: { session } }): Promise<GetAccount | null> => {
    // not signed in
    if (!session) {
      return null;
    }

    const result = await db.query.user.findFirst({
      where: { id: session.session.userId },
      with: {
        cosmoAccount: { columns: { address: true, username: true } },
        cosmoAccounts: linkedCosmoQuery,
        objektLists: true,
        fxRates: {
          columns: { rateToUsd: true },
          orderBy: { date: "desc" },
          limit: 1,
        },
      },
    });

    // broken user account
    if (!result) {
      return null;
    }

    const { cosmoAccount, cosmoAccounts, objektLists, fxRates, ...user } =
      result;
    return {
      user: toCurrentUser(user),
      role: user.role,
      cosmo: cosmoAccount ? toPublicCosmo(cosmoAccount) : undefined,
      cosmoAccounts,
      objektLists,
      fxRateToUsd: fxRates[0]?.rateToUsd ?? null,
    };
  });

/**
 * Fetch the target account.
 */
export const $fetchTargetAccount = createServerFn({ method: "GET" })
  .validator(z.object({ identifier: z.string() }))
  .handler(async ({ data }): Promise<FullAccount> => {
    const account = await fetchFullAccount(data.identifier, getRequestSignal());
    if (!account) {
      throw notFound();
    }
    return account;
  });

/**
 * Fetch the selected artists.
 */
export const $fetchSelectedArtists = createServerFn({ method: "GET" }).handler(
  () => {
    return fetchCookie("artists", selectedArtistsSchema) ?? [];
  },
);

/**
 * Set the selected artists in a cookie.
 */
export const $setSelectedArtist = createServerFn({ method: "POST" })
  .validator(z.object({ artist: z.enum(validArtists) }))
  .handler(async ({ data }) => {
    const artists = await $fetchSelectedArtists();

    let selected = [...artists];
    if (artists.includes(data.artist)) {
      selected = artists.filter((a) => a !== data.artist);
    } else {
      selected.push(data.artist);
    }

    putCookie({
      key: "artists",
      value: selected,
    });

    return selected;
  });
