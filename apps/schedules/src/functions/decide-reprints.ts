import { Chain } from "@/chain";
import { DatabaseIndexer } from "@/db-indexer";
import {
  decideMints,
  GRID_WINDOW_MS,
  REPRINT_ARTISTS,
  REPRINT_SEASONS,
  REPRINT_START,
  SPIN_WINDOW_MS,
} from "@/reprints";
import {
  collections,
  listEventOutbox,
  objekts,
  reprintDecisions,
  transfers,
} from "@apollo/database/indexer/schema";
import { Addresses } from "@apollo/util";
import { and, asc, between, eq, gte, inArray, max, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Data, Effect, Schedule } from "effect";
import type { ScheduledTask } from "../task";

const BATCH_SIZE = 100;

/**
 * Batches per run. Each mint can need a receipt of its own, so a full run takes about half a
 * minute and leaves eRPC to the indexer for the rest.
 */
const MAX_BATCHES = 5;

/**
 * Receipts read at a time.
 */
const RECEIPT_CONCURRENCY = 4;

/**
 * How far behind the newest indexed transfer a mint has to be. By then its block can't be
 * reorganised, and the locks and mints that share its second are indexed too, even while the
 * processor is catching up.
 */
const SETTLE_MS = 2 * 60 * 1000;

/**
 * Decide the oldest undecided mints. Returns how many there were, so the caller can keep going
 * while batches are full.
 *
 * A failed receipt fails the whole batch before anything is stored, and the next run reads the
 * same mints again: skipping one would leave every later reward spun from it wrong.
 */
const decideBatch = Effect.gen(function* () {
  const db = yield* DatabaseIndexer;
  const chain = yield* Chain;

  const [newest] = yield* db.select({ transfer: max(transfers.timestamp) }).from(transfers);
  const [decided] = yield* db
    .select({ mint: max(reprintDecisions.mintedAt) })
    .from(reprintDecisions);
  if (newest?.transfer == null) return 0;

  // from the newest decided mint's second on, because a full batch can end partway through one
  const mints = yield* db
    .select({
      tokenId: transfers.tokenId,
      to: transfers.to,
      timestamp: transfers.timestamp,
      hash: transfers.hash,
      artist: collections.artist,
      season: collections.season,
      member: collections.member,
      class: collections.class,
      collectionNo: collections.collectionNo,
    })
    .from(transfers)
    .innerJoin(collections, eq(collections.id, transfers.collectionId))
    .where(
      and(
        eq(transfers.from, Addresses.NULL),
        between(
          transfers.timestamp,
          decided?.mint ?? REPRINT_START,
          new Date(newest.transfer.getTime() - SETTLE_MS),
        ),
        eq(collections.onOffline, "online"),
        inArray(collections.artist, REPRINT_ARTISTS),
        inArray(collections.season, REPRINT_SEASONS),
        notExists(
          db
            .select({ one: sql`1` })
            .from(reprintDecisions)
            .where(eq(reprintDecisions.tokenId, transfers.tokenId)),
        ),
      ),
    )
    .orderBy(asc(transfers.timestamp), asc(transfers.id))
    .limit(BATCH_SIZE)
    .comment({ fn: "decideReprints" });

  const first = mints[0];
  const last = mints.at(-1);
  if (first === undefined || last === undefined) return 0;

  const receipts = yield* Effect.forEach(
    new Set(mints.map((mint) => mint.hash)),
    (hash) => chain.comoByMint(hash),
    { concurrency: RECEIPT_CONCURRENCY },
  );
  const como = new Map(receipts.flatMap((receipt) => [...receipt]));
  const paidMints = yield* Effect.forEach(mints, (mint) => {
    const paid = como.get(mint.tokenId);
    return paid === undefined
      ? Effect.fail(
          new MintNotInReceiptError({ message: `objekt ${mint.tokenId} in ${mint.hash}` }),
        )
      : Effect.succeed({ ...mint, como: paid });
  });

  const accounts = [...new Set(mints.map((mint) => mint.to))];
  const isReprint = sql<boolean>`coalesce(${reprintDecisions.isReprint}, false)`;

  const reward = alias(reprintDecisions, "reward");
  const spins = yield* db
    .select({
      tokenId: transfers.tokenId,
      from: transfers.from,
      timestamp: transfers.timestamp,
      artist: collections.artist,
      season: collections.season,
      isReprint,
    })
    .from(transfers)
    .innerJoin(collections, eq(collections.id, transfers.collectionId))
    .leftJoin(reprintDecisions, eq(reprintDecisions.tokenId, transfers.tokenId))
    .where(
      and(
        inArray(transfers.from, accounts),
        eq(transfers.to, Addresses.SPIN),
        between(
          transfers.timestamp,
          new Date(first.timestamp.getTime() - SPIN_WINDOW_MS.max),
          new Date(last.timestamp.getTime() - SPIN_WINDOW_MS.min),
        ),
        notExists(
          db
            .select({ one: sql`1` })
            .from(reward)
            .where(eq(reward.spunTokenId, transfers.tokenId)),
        ),
      ),
    )
    .orderBy(asc(transfers.timestamp), asc(transfers.id));

  const earliestLock = new Date(first.timestamp.getTime() - GRID_WINDOW_MS);
  const locks = yield* db
    .select({
      tokenId: objekts.id,
      owner: objekts.owner,
      timestamp: listEventOutbox.timestamp,
      artist: collections.artist,
      season: collections.season,
      member: collections.member,
      isReprint,
    })
    .from(listEventOutbox)
    .innerJoin(objekts, eq(objekts.id, listEventOutbox.tokenId))
    .innerJoin(collections, eq(collections.id, objekts.collectionId))
    .leftJoin(reprintDecisions, eq(reprintDecisions.tokenId, objekts.id))
    .where(
      and(
        // rows are stored after their block, and only this column is indexed
        gte(listEventOutbox.createdAt, earliestLock),
        eq(listEventOutbox.type, "transferability"),
        eq(listEventOutbox.transferable, false),
        between(
          listEventOutbox.timestamp,
          earliestLock,
          new Date(last.timestamp.getTime() + GRID_WINDOW_MS),
        ),
        // a locked objekt can't leave the account that completed the grid
        inArray(objekts.owner, accounts),
        eq(collections.class, "First"),
      ),
    );

  const decisions = decideMints(paidMints, { spins, locks });
  yield* db.insert(reprintDecisions).values(decisions);

  const count = (by: (typeof decisions)[number]["decidedBy"]) =>
    decisions.filter((decision) => decision.decidedBy === by).length;
  yield* Effect.logInfo(
    `Decided ${decisions.length} mints up to ${last.timestamp.toISOString()}: ${count("bought")} bought, ${count("spun")} spun, ${count("grid")} grid, ${count("unknown")} unknown; ${decisions.filter((decision) => decision.isReprint).length} are reprints`,
  );

  return mints.length;
});

/**
 * Work out which objekts are Reprint Series from how each was obtained, and store the answer in
 * `reprint_decision`. Runs every minute, so an objekt is decided a few minutes after its mint,
 * well before the outbox drops the locks a grid is judged by. A minute without a new mint reads
 * no receipts.
 */
export const decideReprintsTask = {
  name: "decide-reprints",
  cron: "* * * * *",
  effect: Effect.repeat(decideBatch, {
    while: (count) => count === BATCH_SIZE,
    schedule: Schedule.recurs(MAX_BATCHES - 1),
  }),
} satisfies ScheduledTask;

/**
 * The receipt of a mint's transaction doesn't mint it, so its COMO can't be told.
 */
export class MintNotInReceiptError extends Data.TaggedError("MintNotInReceiptError")<{
  readonly message: string;
}> {}
