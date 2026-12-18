import ProfileCardImage from "@/components/og/profile-card-image";
import { getObjektFrontImageUrl } from "@/lib/client/objekt-util";
import { $fetchPins } from "@/lib/functions/pins";
import { remember, uncached } from "@/lib/server/cache.server";
import { fetchFullAccount } from "@/lib/server/cosmo-accounts.server";
import { indexer } from "@/lib/server/db/indexer";
import { fetchCardImages, renderOgCard } from "@/lib/server/og-card.server";
import { profileIdentifier } from "@/lib/universal/cosmo-accounts";
import {
  cardSeed,
  placeCards,
  PROFILE_CARD_MAX_OBJEKTS,
} from "@/lib/universal/profile-card";
import type {
  ProfileCard,
  ProfileCardObjekt,
} from "@/lib/universal/profile-card";
import {
  collections,
  objekts,
  transfers,
} from "@apollo/database/indexer/schema";
import { addr, Addresses, isAddress, isEqual } from "@apollo/util";
import { desc, eq, min } from "drizzle-orm";

/**
 * Gather everything a profile card shows: pinned objekts, or the most
 * recently received ones when nothing is pinned, plus the account's stats.
 * Undefined for the spin account, which holds millions of objekts.
 * Count: cached for 24 hours
 * Join date: cached for 7 days
 */
export async function fetchProfileCard(
  identifier: string,
  signal?: AbortSignal,
): Promise<ProfileCard | undefined> {
  const account = await fetchFullAccount(identifier, signal);
  if (account === undefined) return undefined;

  const address = addr(account.cosmo.address);
  if (isEqual(address, Addresses.SPIN)) return undefined;

  const name = profileIdentifier(account.cosmo);
  // an address without an account only earns cache keys once it has held an objekt
  const known = !account.cosmo.isAddress;
  return {
    name,
    isAddress: isAddress(name),
    objekts: await fetchCardObjekts(identifier, address),
    objektCount: await remember(
      `objekt-count:v1:${address}`,
      60 * 60 * 24,
      async () => {
        const count = await indexer.$count(objekts, eq(objekts.owner, address));
        return count > 0 || known ? count : uncached(count);
      },
    ),
    since: await remember(
      `first-transfer:v1:${address}`,
      60 * 60 * 24 * 7,
      async () => {
        const [row] = await indexer
          .select({ at: min(transfers.timestamp) })
          .from(transfers)
          .where(eq(transfers.to, address));
        const at = row?.at?.toISOString() ?? null;
        return at !== null || known ? at : uncached(at);
      },
    ),
  };
}

/**
 * Pinned objekts in pin order, falling back to the latest received.
 */
async function fetchCardObjekts(
  identifier: string,
  address: string,
): Promise<ProfileCardObjekt[]> {
  const pins = await $fetchPins({ data: { username: identifier } });
  const pinned = pins.flatMap((pin) =>
    pin.kind === "objekt"
      ? [
          {
            tokenId: String(pin.objekt.objekt.tokenId),
            image: getObjektFrontImageUrl(pin.objekt.collection, "thumbnail"),
          },
        ]
      : [],
  );
  if (pinned.length > 0) return pinned.slice(0, PROFILE_CARD_MAX_OBJEKTS);

  // no pins, falling back to latest objekts
  const rows = await indexer
    .select({
      tokenId: objekts.id,
      slug: collections.slug,
      frontImage: collections.frontImage,
      frontImageVersion: collections.frontImageVersion,
    })
    .from(objekts)
    .innerJoin(collections, eq(collections.id, objekts.collectionId))
    .where(eq(objekts.owner, address))
    .orderBy(desc(objekts.receivedAt))
    .limit(PROFILE_CARD_MAX_OBJEKTS)
    .comment({ fn: "fetchProfileCardObjekts" });

  return rows.map((row) => ({
    tokenId: row.tokenId,
    image: getObjektFrontImageUrl(row, "thumbnail"),
  }));
}

/**
 * Render a profile card, placing only the objekts whose images downloaded.
 */
export async function renderProfileCard(card: ProfileCard) {
  const { images, shown } = await fetchCardImages(
    card.objekts.map((objekt) => objekt.image),
  );
  const placed = card.objekts.filter((objekt) => shown(objekt.image) !== null);

  return await renderOgCard(
    <ProfileCardImage
      card={card}
      images={placed.map((objekt) => objekt.image)}
      placements={placeCards(
        placed.length,
        cardSeed(card.objekts.map((objekt) => objekt.tokenId)),
      )}
    />,
    images,
  );
}
