import { indexer } from "@/lib/server/db/indexer";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import type { WantMatch } from "@/lib/universal/trade-listings";
import { hasReprint, type ObjektVersion, REPRINT_START } from "@apollo/cosmo/reprints";
import { objekts, reprintDecisions } from "@apollo/database/indexer/schema";
import { and, between, eq, gte, inArray, isNull, lt, or, sql, type SQLWrapper } from "drizzle-orm";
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

// what decide-reprints stored for a token, null without a row, looked up by primary key
const decision = (tokenId: SQLWrapper) =>
  sql<
    boolean | null
  >`(select ${reprintDecisions.isReprint} from ${reprintDecisions} where ${reprintDecisions.tokenId} = ${tokenId})`;

/**
 * Token ids of the owner's Reprint Series copies, with `unjudged` also the mints nobody has judged
 * yet. It looks up each copy that could be one by primary key: as a join, Postgres may read the
 * whole table for an account that has a handful.
 */
async function readReprintCandidates(owner: string, { unjudged }: { unjudged: boolean }) {
  const rows = await indexer
    .select({ id: objekts.id })
    .from(objekts)
    .where(
      and(
        eq(objekts.owner, owner),
        gte(objekts.receivedAt, REPRINT_START),
        ...withCollectionsMatching([isJudged]),
        unjudged
          ? sql`coalesce(${decision(objekts.id)}, ${gte(objekts.mintedAt, REPRINT_START)})`
          : sql`${decision(objekts.id)}`,
      ),
    )
    .comment({ fn: "readReprintCandidates" });
  return rows.map(({ id }) => id);
}

/**
 * Token ids of every Reprint Series copy the owner has, for a read of their whole account, where
 * naming the copies as readReprintIds() does could pass more parameters than a statement takes.
 */
export async function readOwnedReprintIds(owner: string) {
  return new Set(await readReprintCandidates(owner, { unjudged: false }));
}

/**
 * Whether a token is a Reprint Series copy, as a column for a query that reads named tokens. It
 * looks each one up by primary key: written as an `exists`, Postgres may read the whole table into
 * a hash first. A query over an owner's objekts asks about the ones it returns, with
 * fetchReprintIds() or readReprintIds(), instead of about every row it reads.
 */
export const isReprint = (tokenId: SQLWrapper) =>
  sql<boolean>`coalesce(${decision(tokenId)}, false)`;

/**
 * Which version an objekt is, as a column for a query that names its objekts and joins their
 * collections: what decide-reprints stored, looked up by primary key as isReprint() is, else
 * original. Null for the few minutes before it has judged a mint, when it could be either.
 */
export const objektVersion = sql<ObjektVersion | null>`coalesce((select case when ${reprintDecisions.isReprint} then 'reprint' else 'original' end from ${reprintDecisions} where ${reprintDecisions.tokenId} = ${objekts.id}), case when ${lt(objekts.mintedAt, REPRINT_START)} or not (${isJudged}) then 'original' end)`;

/**
 * Which of the copies are of one version, leaving out the ones nobody has judged yet. Every copy
 * has to be of a collection decide-reprints judges.
 *
 * It is for the thousands of copies open listings offer, whose mint dates objektVersion would read
 * one by one, which takes seconds once they have left the cache. Mints are judged oldest first, so
 * only one since the newest judged can still be waiting, and it reads those few instead. Their
 * range ends at infinity because with no end Postgres expects a third of the table to match, and
 * scans it.
 */
export async function readVersions(tokenIds: number[], version: ObjektVersion) {
  const newestJudged = sql`(select coalesce(max(${reprintDecisions.mintedAt}), ${sql.param(REPRINT_START, objekts.mintedAt)}) from ${reprintDecisions})`;
  const unjudged = indexer
    .select({ id: objekts.id })
    .from(objekts)
    .where(
      and(between(objekts.mintedAt, newestJudged, sql`'infinity'`), isNull(decision(objekts.id))),
    );
  const copies = await indexer
    .select({ id: sql<string>`copy.id`, isReprint: reprintDecisions.isReprint })
    .from(sql`unnest(${sql.param(tokenIds.map(String))}::text[]) as copy(id)`)
    .leftJoin(reprintDecisions, eq(reprintDecisions.tokenId, sql`copy.id`))
    .where(sql`copy.id not in (${unjudged})`)
    .comment({ fn: "readVersions" });

  return copies
    .filter(({ isReprint }) => (isReprint === true) === (version === "reprint"))
    .map(({ id }) => Number(id));
}

/**
 * Filter a query over an owner's objekts to one version, as objektVersion tells them. The owner's
 * reprints are read once, here, so a page and its count share the answer and neither query looks
 * up the copies it reads. They come back as one array behind a hashed filter, as in
 * withCollectionsMatching(), because comparing every copy with the array itself takes far longer.
 */
export async function withVersion(owner: string, version: ObjektVersion | null | undefined) {
  if (!version) return [];

  // an original is everything but the reprints and the mints nobody has judged yet
  const ids = await readReprintCandidates(owner, { unjudged: version === "original" });
  const isCandidate = sql`${objekts.id} in (select unnest(${sql.param(ids)}::text[]))`;
  return version === "reprint"
    ? [gte(objekts.receivedAt, REPRINT_START), sql`(${isCandidate}) is true`]
    : [sql`(${isCandidate}) is not true`];
}

/**
 * Filter an owner's objekts, already held to the collections some `matches` cover, to the version
 * each match takes of its own.
 */
export async function withMatchVersions(owner: string, matches: readonly WantMatch[]) {
  const [only, ...others] = matches;
  if (only !== undefined && others.length === 0) return await withVersion(owner, only.version);

  const each = [];
  for (const { ranges, slugs, version } of matches) {
    each.push(
      and(
        ...withCollectionsMatching([withWantMatch(ranges, slugs)]),
        ...(await withVersion(owner, version)),
      ),
    );
  }
  const any = or(...each);
  return any === undefined ? [] : [any];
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
