import { db } from "@/lib/server/db";
import { indexer } from "@/lib/server/db/indexer";
import { authenticatedMiddleware } from "@/lib/server/middlewares";
import { ExpectedError } from "@/lib/universal/errors/expected";
import { generateDiscordListSchema } from "@/lib/universal/schema/objekt-list";
import { collections, members } from "@apollo/database/indexer/schema";
import type { Collection } from "@apollo/database/indexer/types";
import type { ObjektListEntry } from "@apollo/database/web/types";
import { createServerFn } from "@tanstack/react-start";
import { eq, inArray } from "drizzle-orm";

/**
 * Generate a Discord have/want list.
 */
export const $generateDiscordList = createServerFn({ method: "POST" })
  .validator(generateDiscordListSchema)
  .middleware([authenticatedMiddleware])
  .handler(async ({ data, context }) => {
    // fetch lists and associated entries
    const lists = await db.query.objektLists.findMany({
      where: {
        id: {
          in: [data.haveId, data.wantId],
        },
        userId: context.session.session.userId,
      },
      with: {
        entries: true,
      },
    });

    const have = lists.find((l) => l.id === data.haveId);
    const want = lists.find((l) => l.id === data.wantId);

    if (!have || !want) {
      throw new ExpectedError("discord_lists_required");
    }

    // fetch collections from the indexer
    const unique = new Set([
      ...have.entries.map((e) => e.collectionId),
      ...want.entries.map((e) => e.collectionId),
    ]);

    if (unique.size === 0) {
      throw new ExpectedError("discord_list_empty");
    }

    // join the canonical member sort order onto each collection for grouping
    const listCollections = await indexer
      .select({
        slug: collections.slug,
        season: collections.season,
        collectionNo: collections.collectionNo,
        member: collections.member,
        artist: collections.artist,
        memberSortOrder: members.sortOrder,
      })
      .from(collections)
      .leftJoin(members, eq(members.name, collections.member))
      .where(inArray(collections.slug, Array.from(unique)));

    // map into discord format
    const haveCollections = format(
      listCollections,
      have.entries,
      have.type === "sale" ? have.currency : null,
    );
    const wantCollections = format(
      listCollections,
      want.entries,
      want.type === "sale" ? want.currency : null,
    );

    const result = [
      "Have:",
      haveCollections.join("\n"),
      "",
      "Want:",
      wantCollections.join("\n"),
    ].join("\n");

    return result;
  });

type CollectionSubset = Pick<
  Collection,
  "slug" | "member" | "season" | "collectionNo" | "artist"
> & {
  memberSortOrder: number | null;
};

type CollectionWithEntry = CollectionSubset & {
  quantity?: number;
  price?: number | null;
};

/**
 * Formats a list of collections for a single member.
 */
function formatMemberCollections(
  collections: CollectionWithEntry[],
  currency: string | null,
): string {
  return collections
    .map((c) => {
      let label: string;
      if (c.artist === "idntt") {
        label = `${c.season} ${c.collectionNo}`;
      } else {
        const match = c.season.match(/([A-Za-z]+)(\d+)/);
        if (!match) {
          label = `${c.season.at(0)}${c.collectionNo}`;
        } else {
          const [, seasonText, seasonNum] = match;
          const firstLetter = seasonText?.at(0) ?? "";
          const seasonPart = firstLetter.repeat(parseInt(seasonNum ?? "0", 10));
          label = `${seasonPart}${c.collectionNo}`;
        }
      }

      if (currency && c.quantity !== undefined) {
        const qty = c.quantity > 1 ? ` x${c.quantity}` : "";
        const price = c.price != null ? ` (${c.price.toLocaleString("en")} ${currency})` : "";
        return `${label}${qty}${price}`;
      }
      return label;
    })
    .sort()
    .join(", ");
}

/**
 * Format a list of collections and entries into a string, grouped and sorted by member.
 */
function format(
  collectionList: CollectionSubset[],
  entries: ObjektListEntry[],
  currency: string | null,
): string[] {
  // create a map for quick collection lookup by slug
  const collectionsMap = new Map(collectionList.map((c) => [c.slug, c]));

  // group collections by member, carrying entry metadata
  const groupedCollectionsByMember = new Map<string, CollectionWithEntry[]>();
  for (const entry of entries) {
    const collection = collectionsMap.get(entry.collectionId);
    if (collection) {
      const memberCollections = groupedCollectionsByMember.get(collection.member) ?? [];
      memberCollections.push({
        ...collection,
        quantity: entry.quantity,
        price: entry.price,
      });
      groupedCollectionsByMember.set(collection.member, memberCollections);
    }
  }

  // sort members by their canonical indexer sort order (carried on each row)
  return Array.from(groupedCollectionsByMember.entries())
    .sort(([, a], [, b]) => {
      const orderA = a[0]?.memberSortOrder ?? Number.MAX_SAFE_INTEGER;
      const orderB = b[0]?.memberSortOrder ?? Number.MAX_SAFE_INTEGER;
      return orderA - orderB;
    })
    .map(([member, memberCollections]) => {
      const formattedCollections = formatMemberCollections(memberCollections, currency);
      return `${member} ${formattedCollections}`;
    });
}
