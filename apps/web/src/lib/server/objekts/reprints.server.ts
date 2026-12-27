import { indexer } from "@/lib/server/db/indexer";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import { hasReprint, REPRINT_START } from "@apollo/cosmo/reprints";
import { reprintDecisions } from "@apollo/database/indexer/schema";
import { and, eq, inArray, sql, type SQLWrapper } from "drizzle-orm";

/**
 * Which of the copies are Reprint Series ones, by token id.
 * Asked once a page's copies are known, so the page's own query keeps its plan. Only a copy
 * received since the sale opened can be one, which leaves out nearly all of a large account's.
 */
export async function fetchReprintIds(copies: Objekt.Objekt[]) {
  return await readReprintIds(
    copies
      .filter(
        ({ collection, objekt }) =>
          new Date(objekt.acquiredAt) >= REPRINT_START && hasReprint(collection),
      )
      .map(({ objekt }) => objekt.tokenId),
  );
}

/**
 * Which of the tokens are Reprint Series copies.
 */
export async function readReprintIds(tokenIds: number[]) {
  if (tokenIds.length === 0) return new Set<number>();

  const reprints = await indexer
    .select({ tokenId: reprintDecisions.tokenId })
    .from(reprintDecisions)
    .where(
      and(
        inArray(reprintDecisions.tokenId, tokenIds.map(String)),
        eq(reprintDecisions.isReprint, true),
      ),
    )
    .comment({ fn: "readReprintIds" });

  return new Set(reprints.map(({ tokenId }) => Number(tokenId)));
}

/**
 * Whether a token is a Reprint Series copy, as a column for a query that reads named tokens. It
 * looks each one up by primary key: written as an `exists`, Postgres may read the whole table into
 * a hash first. A query over an owner's objekts asks about the ones it returns, with
 * fetchReprintIds() or readReprintIds(), instead of about every row it reads.
 */
export const isReprint = (tokenId: SQLWrapper) =>
  sql<boolean>`coalesce((select ${reprintDecisions.isReprint} from ${reprintDecisions} where ${reprintDecisions.tokenId} = ${tokenId}), false)`;

/**
 * The objekt with whether it is one of the reprints.
 */
export function withReprint(
  { collection, objekt }: Objekt.Objekt,
  reprints: ReadonlySet<number>,
): Objekt.Objekt {
  return { collection, objekt: { ...objekt, isReprint: reprints.has(objekt.tokenId) } };
}
