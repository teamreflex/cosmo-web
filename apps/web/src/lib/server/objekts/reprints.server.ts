import { indexer } from "@/lib/server/db/indexer";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import { hasReprint, REPRINT_START } from "@apollo/cosmo/reprints";
import { reprintDecisions } from "@apollo/database/indexer/schema";
import { and, eq, inArray } from "drizzle-orm";

/**
 * Which of the copies are Reprint Series ones, by token id.
 * Asked once a page's copies are known, so the page's own query keeps its plan. Only a copy
 * received since the sale opened can be one, which leaves out nearly all of a large account's.
 */
export async function fetchReprintIds(copies: Objekt.Objekt[]) {
  const tokenIds = copies
    .filter(
      ({ collection, objekt }) =>
        new Date(objekt.acquiredAt) >= REPRINT_START && hasReprint(collection),
    )
    .map(({ objekt }) => String(objekt.tokenId));
  if (tokenIds.length === 0) return new Set<number>();

  const reprints = await indexer
    .select({ tokenId: reprintDecisions.tokenId })
    .from(reprintDecisions)
    .where(and(inArray(reprintDecisions.tokenId, tokenIds), eq(reprintDecisions.isReprint, true)))
    .comment({ fn: "fetchReprintIds" });

  return new Set(reprints.map(({ tokenId }) => Number(tokenId)));
}

/**
 * The objekt with whether it is one of the reprints.
 */
export function withReprint(
  { collection, objekt }: Objekt.Objekt,
  reprints: ReadonlySet<number>,
): Objekt.Objekt {
  return { collection, objekt: { ...objekt, isReprint: reprints.has(objekt.tokenId) } };
}
