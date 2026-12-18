import ProgressCardImage from "@/components/og/progress-card-image";
import { $fetchArtists } from "@/lib/functions/artists";
import {
  $fetchArtistStatsByAddress,
  $fetchMemberCompletion,
  $fetchProgressRank,
} from "@/lib/functions/progress";
import { fetchFullAccount } from "@/lib/server/cosmo-accounts.server";
import { indexer } from "@/lib/server/db/indexer";
import { fetchCardImages, renderOgCard } from "@/lib/server/og-card.server";
import { countObtainable } from "@/lib/server/progress.server";
import { profileIdentifier } from "@/lib/universal/cosmo-accounts";
import { topMembers } from "@/lib/universal/progress";
import type { ProgressCard } from "@/lib/universal/progress-card";
import { collectionOwners } from "@apollo/database/indexer/schema";
import { accountName, addr, Addresses, isAddress, isEqual } from "@apollo/util";
import { eq } from "drizzle-orm";

/**
 * Gather what a progress card shows, read as the progress page reads it: the
 * member's card when a member is given, otherwise the overview. Undefined for
 * a name that isn't a member, a profile that can't be found, and the spin
 * account, whose progress isn't supported.
 */
export async function fetchProgressCard(
  identifier: string,
  memberName: string | null,
  signal?: AbortSignal,
): Promise<ProgressCard | undefined> {
  const { artists } = await $fetchArtists();
  const lookup = new Map(
    Object.values(artists).flatMap((artist) =>
      artist.artistMembers.map(
        (member) =>
          [member.name, { member, artist }] satisfies [string, unknown],
      ),
    ),
  );
  // only a member's exact name has a card, so the set of image URLs stays bounded
  const selected = memberName === null ? undefined : lookup.get(memberName);
  if (memberName !== null && selected === undefined) return undefined;

  const account = await fetchFullAccount(identifier, signal);
  if (account === undefined) return undefined;

  const address = addr(account.cosmo.address);
  if (isEqual(address, Addresses.SPIN)) return undefined;

  const name = profileIdentifier(account.cosmo);
  const profile = { name: accountName(name), isAddress: isAddress(name) };

  if (selected !== undefined) {
    const { member, artist } = selected;
    const rank = await $fetchProgressRank({
      data: { address, member: member.name },
    });
    return {
      kind: "member",
      profile,
      member: {
        name: member.name,
        color: member.primaryColorHex,
        photo: member.profileImageUrl,
      },
      artist: { name: artist.title, logo: artist.logoImageUrl },
      owned: rank?.count ?? 0,
      total: await countObtainable({
        member: member.name,
        onlineType: null,
        season: null,
      }),
      rank,
    };
  }

  const stats = (
    await $fetchArtistStatsByAddress({ data: { address } })
  ).flatMap((stat) => stat.members);
  const completion = await $fetchMemberCompletion({ data: { address } });

  return {
    kind: "overview",
    profile,
    objekts: stats.reduce((sum, stat) => sum + stat.count, 0),
    collections: await indexer.$count(
      collectionOwners,
      eq(collectionOwners.owner, address),
    ),
    members: topMembers(stats, completion, (name) => lookup.has(name)).flatMap(
      (stat) => {
        const entry = lookup.get(stat.name);
        return entry === undefined
          ? []
          : [
              {
                name: stat.name,
                color: entry.member.primaryColorHex,
                photo: entry.member.profileImageUrl,
                completion:
                  stat.completion === undefined
                    ? null
                    : {
                        owned: stat.completion.count,
                        total: stat.completion.total,
                      },
                objekts: stat.count,
              },
            ];
      },
    ),
  };
}

/**
 * Render a progress card, dropping any image that failed to download.
 */
export async function renderProgressCard(card: ProgressCard) {
  const { images, shown } = await fetchCardImages(
    [],
    card.kind === "member"
      ? [card.member.photo, card.artist.logo]
      : card.members.map((member) => member.photo),
  );

  return await renderOgCard(
    <ProgressCardImage
      card={
        card.kind === "member"
          ? {
              ...card,
              member: { ...card.member, photo: shown(card.member.photo) },
              artist: { ...card.artist, logo: shown(card.artist.logo) },
            }
          : {
              ...card,
              members: card.members.map((member) => ({
                ...member,
                photo: shown(member.photo),
              })),
            }
      }
    />,
    images,
  );
}
