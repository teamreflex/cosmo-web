import { indexer } from "@/lib/server/db/indexer";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import type { WantMatch } from "@/lib/universal/trade-listings";
import { hasReprint, type ObjektVersion, REPRINT_START } from "@apollo/cosmo/reprints";
import { collections, objekts, reprintDecisions } from "@apollo/database/indexer/schema";
import { and, eq, gte, inArray, isNull, lt, or, sql, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { isJudged, withCollectionsMatching, withWantMatch } from "./filters.server";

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

// the owner's Reprint Series copies, as a query over the ones received since the sale opened
function selectOwnedReprints(owner: string) {
  const recent = alias(objekts, "recent");
  return indexer
    .select({ id: recent.id })
    .from(recent)
    .innerJoin(reprintDecisions, eq(reprintDecisions.tokenId, recent.id))
    .where(
      and(
        eq(recent.owner, owner),
        gte(recent.receivedAt, REPRINT_START),
        eq(reprintDecisions.isReprint, true),
      ),
    );
}

/**
 * Token ids of every Reprint Series copy the owner has, for a read of their whole account, where
 * naming the copies as readReprintIds() does could pass more parameters than a statement takes.
 */
export async function readOwnedReprintIds(owner: string) {
  const reprints = await selectOwnedReprints(owner).comment({ fn: "readOwnedReprintIds" });
  return new Set(reprints.map(({ id }) => id));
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
 * Which version an objekt is, as a column for a query that names its objekts and joins their
 * collections: what decide-reprints stored, looked up by primary key as isReprint() is, else
 * original. Null for the few minutes before it has judged a mint, when it could be either.
 */
export const objektVersion = sql<ObjektVersion | null>`coalesce((select case when ${reprintDecisions.isReprint} then 'reprint' else 'original' end from ${reprintDecisions} where ${reprintDecisions.tokenId} = ${objekts.id}), case when ${lt(objekts.mintedAt, REPRINT_START)} or not (${isJudged}) then 'original' end)`;

/**
 * Filter a query over an owner's objekts to one version, as objektVersion tells them. It reads the
 * owner's copies received since the sale opened once, through their index, and leaves the rest of
 * the account alone: `is true` keeps that a hashed filter, as in withCollectionsMatching(), where
 * a lookup per objekt is costed for the whole account and turns JIT on.
 */
export function withVersion(owner: string, version: ObjektVersion | null) {
  if (version === null) return [];
  if (version === "reprint") {
    return [sql`(${objekts.id} in (${selectOwnedReprints(owner)})) is true`];
  }

  const recent = alias(objekts, "recent");
  // everything but the reprints and the mints nobody has judged yet
  return [
    sql`(${objekts.id} in (${indexer
      .select({ id: recent.id })
      .from(recent)
      .leftJoin(reprintDecisions, eq(reprintDecisions.tokenId, recent.id))
      .innerJoin(collections, eq(collections.id, recent.collectionId))
      .where(
        and(
          eq(recent.owner, owner),
          gte(recent.receivedAt, REPRINT_START),
          or(
            eq(reprintDecisions.isReprint, true),
            and(isNull(reprintDecisions.isReprint), gte(recent.mintedAt, REPRINT_START), isJudged),
          ),
        ),
      )})) is not true`,
  ];
}

/**
 * Filter an owner's objekts, already held to the collections some `matches` cover, to the version
 * each match takes of its own.
 */
export function withMatchVersions(owner: string, matches: readonly WantMatch[]) {
  const [only, ...others] = matches;
  if (only !== undefined && others.length === 0) return withVersion(owner, only.version);

  const each = or(
    ...matches.map(({ ranges, slugs, version }) =>
      and(
        ...withCollectionsMatching([withWantMatch(ranges, slugs)]),
        ...withVersion(owner, version),
      ),
    ),
  );
  return each === undefined ? [] : [each];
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
