import { DatabaseIndexer } from "@/db-indexer";
import {
  collections,
  objekts,
  serialConfirmations,
  serialReservations,
} from "@apollo/database/indexer/schema";
import {
  claimBlocks,
  collectionKind,
  type CollectionObjekts,
  estimateAbove,
  estimateSerials,
  isChunked,
  readsAlone,
  type Reservation,
  type ReservationSpan,
  reservationSpans,
  type SerialUpdate,
  spanGaps,
  tokenIdRanges,
  toReservation,
} from "@apollo/serial-estimation";
import { and, desc, eq, gt, gte, lt, lte, ne, or, sql } from "drizzle-orm";
import { Duration, Effect } from "effect";
import type { ScheduledTask } from "../task";

type CollectionRef = {
  id: string;
  slug: string;
  onOffline: "online" | "offline";
};

/**
 * Rows per serial update statement, and the pause after each.
 * A changed serial rewrites the objekt's entry in every index of the table, so a statement stays
 * small enough to hold its row locks for tens of milliseconds, and the pause keeps a large
 * rewrite from outrunning WAL shipping and vacuum.
 */
const WRITE_BATCH = 100;
const WRITE_PAUSE = Duration.millis(500);

/**
 * The pause between collections, which leaves the database and this process's one indexer
 * connection to other work while a run reads thousands of them.
 */
const LOAD_PAUSE = Duration.millis(100);

/**
 * Ids per statement when objekts are looked up one id at a time, and collections by id.
 */
const LOOKUP_BATCH = 500;

/**
 * How many of the newest mints are read for the highest token id minted.
 * Digital mints take the next id, so it is among them unless that many physicals were scanned in
 * a row.
 */
const NEWEST_MINTS = 1000;

const tokenId = sql`${objekts.id}::int4`.mapWith(Number);

const objektColumns = {
  tokenId,
  serial: objekts.serial,
  mintedAt: sql`extract(epoch from ${objekts.mintedAt}) * 1000`.mapWith(Number),
};

export const collectionColumns = {
  id: collections.id,
  slug: collections.slug,
  onOffline: collections.onOffline,
};

/**
 * Objekt ids are varchar, so an inclusive token-id range becomes primary-key
 * range scans, one per digit count it spans (see `tokenIdRanges`), each
 * guarded by length.
 */
function tokenIdBetween(from: number, to: number) {
  return or(
    ...tokenIdRanges(from, to).map((range) =>
      and(
        gte(objekts.id, String(range.from)),
        lte(objekts.id, String(range.to)),
        eq(sql`length(${objekts.id})`, range.digits),
      ),
    ),
  );
}

/**
 * Other collections' objekts among the token ids, looked up one id at a time, a batch per
 * statement.
 * Only an id that is stored visits the table. `first` stops after the first batch that finds one.
 */
const probeOthers = Effect.fn("probeOthers")(function* (
  collectionId: string,
  tokenIds: readonly number[],
  first: boolean,
) {
  const db = yield* DatabaseIndexer;
  const found: number[] = [];
  for (
    let index = 0;
    index < tokenIds.length && !(first && found.length > 0);
    index += LOOKUP_BATCH
  ) {
    const rows = yield* db
      .select({ tokenId })
      .from(objekts)
      .where(
        and(
          sql`${objekts.id} = any(${sql.param(
            tokenIds.slice(index, index + LOOKUP_BATCH).map(String),
          )}::text[])`,
          ne(objekts.collectionId, collectionId),
        ),
      );
    found.push(...rows.map((row) => row.tokenId));
  }
  return found;
});

/**
 * A span's range as its collection sees it (see `Reservation`).
 * A range that isn't cut into chunks needs no read. For any other, the read is whichever one
 * stays on the range's own ids:
 * - A range whose ids sort together is counted from the primary key alone. Only a count above
 *   what the collection holds there is followed up: by a count of both from their indexes, then
 *   by a lookup of the ids between its own.
 * - Any other range is probed id by id: the ids between its own that the collection doesn't
 *   hold, then the ids outside them.
 */
const loadReservation = Effect.fn("loadReservation")(function* (
  collectionId: string,
  span: ReservationSpan,
  held: ReadonlySet<number>,
  highest: number,
) {
  if (!isChunked(span)) {
    return toReservation(span, [], false, []);
  }

  const [range, ...rest] = tokenIdRanges(span.lo + 1, span.hi - 1);
  if (
    range === undefined ||
    rest.length > 0 ||
    !readsAlone(range.from, highest)
  ) {
    const between = yield* probeOthers(
      collectionId,
      spanGaps(span, held),
      false,
    );
    // one id outside its span marks the range shared
    const witnessed =
      between.length === 0 &&
      (yield* probeOthers(
        collectionId,
        [
          ...Array.from(
            { length: span.min - span.lo - 1 },
            (_, offset) => span.lo + 1 + offset,
          ),
          ...Array.from(
            { length: span.hi - span.max - 1 },
            (_, offset) => span.max + 1 + offset,
          ),
        ],
        true,
      )).length > 0;
    return toReservation(span, between, witnessed, []);
  }

  const db = yield* DatabaseIndexer;
  const inRange = tokenIdBetween(span.lo + 1, span.hi - 1);
  // as many stored in the range as the collection held there when it was read are all its own
  const [stored] = yield* db
    .select({ objekts: sql`count(*)::int4`.mapWith(Number) })
    .from(objekts)
    .where(inRange);
  if (
    (stored?.objekts ?? 0) <=
    span.max - span.min + 1 - spanGaps(span, held).length
  ) {
    return toReservation(span, [], false, []);
  }

  /**
   * More are other collections' objekts, unless some of its own were scanned since.
   * One statement counts every objekt in the range less the collection's own, so both counts see
   * the same objekts.
   */
  const counts = yield* db
    .select({ objekts: sql`count(*)::int4`.mapWith(Number).as("objekts") })
    .from(objekts)
    .where(inRange)
    .unionAll(
      db
        .select({ objekts: sql`-count(*)::int4`.mapWith(Number).as("objekts") })
        .from(objekts)
        .where(and(eq(objekts.collectionId, collectionId), inRange)),
    );
  if (counts.reduce((others, row) => others + row.objekts, 0) <= 0) {
    return toReservation(span, [], false, []);
  }

  /**
   * Other collections' objekts are in the range. Every id stored between its own is read from the
   * primary key alone, and only the ones it doesn't hold are looked up in the table.
   * With none between its own, they are outside its span.
   */
  const between =
    span.max - span.min > 1
      ? yield* probeOthers(
          collectionId,
          (yield* db
            .select({ tokenId })
            .from(objekts)
            .where(tokenIdBetween(span.min + 1, span.max - 1)))
            .map((row) => row.tokenId)
            .filter((candidate) => !held.has(candidate)),
          false,
        )
      : [];
  return toReservation(span, between, between.length === 0, []);
});

/**
 * The reserved ranges holding any of the token ids, as the collection sees
 * them (see `Reservation`).
 */
const loadReservations = Effect.fn("loadReservations")(function* (
  collectionId: string,
  tokenIds: readonly number[],
  highest: number,
) {
  const db = yield* DatabaseIndexer;
  const ranges = yield* db
    .select({ lo: serialReservations.lo, hi: serialReservations.hi })
    .from(serialReservations)
    .where(
      and(
        lt(serialReservations.lo, Math.max(...tokenIds)),
        gt(serialReservations.hi, Math.min(...tokenIds)),
      ),
    )
    .orderBy(serialReservations.lo);

  const held = new Set(tokenIds);
  const reservations: Reservation[] = [];
  for (const span of reservationSpans(ranges, tokenIds)) {
    reservations.push(
      yield* loadReservation(collectionId, span, held, highest),
    );
  }
  return reservations;
});

/**
 * A collection's objekts as the estimator needs them, with its reservations
 * when it is numbered by them.
 */
const loadCollection = Effect.fn("loadCollection")(function* (
  collection: CollectionRef,
  highest: number,
) {
  const db = yield* DatabaseIndexer;
  const rows = yield* db
    .select(objektColumns)
    .from(objekts)
    .where(eq(objekts.collectionId, collection.id));

  if (collectionKind(collection.slug, collection.onOffline) === "sequential") {
    return {
      kind: "sequential",
      objekts: rows,
      claimBlocks: claimBlocks(collection.slug),
    } satisfies CollectionObjekts;
  }
  return {
    kind: "reserved",
    objekts: rows,
    reservations: yield* loadReservations(
      collection.id,
      rows.map((objekt) => objekt.tokenId),
      highest,
    ),
  } satisfies CollectionObjekts;
});

/**
 * A collection's objekts from `lowest` up to `highest`, with the objekt just below them as the
 * anchor they are counted on from.
 * Nothing when no objekt of the same id length with a serial sits below, which is a collection's
 * first mints.
 */
const loadAbove = Effect.fn("loadAbove")(function* (
  collectionId: string,
  lowest: number,
  highest: number,
) {
  const db = yield* DatabaseIndexer;
  const [anchor] = yield* db
    .select(objektColumns)
    .from(objekts)
    .where(
      and(
        eq(objekts.collectionId, collectionId),
        lt(objekts.id, String(lowest)),
        eq(sql`length(${objekts.id})`, String(lowest).length),
      ),
    )
    .orderBy(desc(objekts.id))
    .limit(1);
  if (anchor === undefined || anchor.serial <= 0) {
    return undefined;
  }

  return {
    anchor,
    objekts: yield* db
      .select(objektColumns)
      .from(objekts)
      .where(
        and(
          eq(objekts.collectionId, collectionId),
          tokenIdBetween(lowest, highest),
        ),
      ),
  };
});

/**
 * The serials of a collection that should change.
 * With `lowest`, the lowest token id that may need a new serial, a digital collection is read
 * from there up and counted on from the objekt below, because a digital serial depends only on
 * the objekts below it.
 * Every other collection is estimated whole: a physical or a coupon set, a collection with a
 * claim block, and one with no anchor below `lowest`.
 */
const estimateCollection = Effect.fn("estimateCollection")(function* (
  collection: CollectionRef,
  lowest: number | undefined,
  highest: number,
  confirmations: ReadonlyMap<number, number>,
) {
  if (
    lowest !== undefined &&
    collectionKind(collection.slug, collection.onOffline) === "sequential" &&
    claimBlocks(collection.slug).length === 0
  ) {
    const above = yield* loadAbove(collection.id, lowest, highest);
    if (above !== undefined) {
      return estimateAbove(above.anchor, above.objekts, confirmations);
    }
  }
  return estimateSerials(
    yield* loadCollection(collection, highest),
    confirmations,
  );
});

/**
 * Every confirmed serial, keyed by token id. The table holds only what staff
 * have confirmed, so one read serves every collection in a run.
 */
const loadConfirmations = Effect.fn("loadConfirmations")(function* () {
  const db = yield* DatabaseIndexer;
  const rows = yield* db
    .select({
      tokenId: sql`${serialConfirmations.tokenId}::int4`.mapWith(Number),
      serial: serialConfirmations.serial,
    })
    .from(serialConfirmations);
  return new Map(rows.map((row) => [row.tokenId, row.serial]));
});

/**
 * The highest token id among the newest mints.
 */
const loadHighest = Effect.fn("loadHighest")(function* () {
  const db = yield* DatabaseIndexer;
  const newest = yield* db
    .select({ tokenId })
    .from(objekts)
    .orderBy(desc(objekts.mintedAt))
    .limit(NEWEST_MINTS);
  return newest.reduce((highest, row) => Math.max(highest, row.tokenId), 0);
});

/**
 * Write serials in one statement, locking the objekts in the order given.
 * The serials travel as one typed array parameter per column, zipped back into rows by `unnest`,
 * so every batch size is the same statement.
 */
const writeSerials = Effect.fn("writeSerials")(function* (
  updates: readonly SerialUpdate[],
) {
  const db = yield* DatabaseIndexer;
  yield* db
    .update(objekts)
    .set({ serial: sql`incoming.serial` })
    .from(
      sql`unnest(
        ${sql.param(updates.map((update) => String(update.tokenId)))}::text[],
        ${sql.param(updates.map((update) => update.serial))}::int4[]
      ) as incoming(id, serial)`,
    )
    .where(sql`${objekts.id} = incoming.id`);
});

/**
 * Re-estimate collections from what is stored and write the serials that differ, a collection at
 * a time, each in token-id order.
 * `lowest` holds, by collection id, the lowest token id that may need a new serial. A digital
 * collection in it is read from that id up, and a collection missing from it is read whole (see
 * `estimateCollection`).
 * A collection is written as soon as it is estimated, so a run paced over minutes never writes an
 * estimate the processor has renumbered since.
 * Estimating from what is stored makes it idempotent: a write lost to the indexer's upsert of a
 * stale objekt is redone on the next run that reads the objekt.
 * Returns how many serials changed.
 */
export const recomputeCollections = Effect.fn("recomputeCollections")(
  function* (
    refs: readonly CollectionRef[],
    lowest: ReadonlyMap<string, number> = new Map(),
  ) {
    const confirmations = yield* loadConfirmations();
    // never below an id the caller knows of, whatever the newest mints were
    const highest = Math.max(yield* loadHighest(), ...lowest.values());
    let changed = 0;
    for (const [position, collection] of refs.entries()) {
      if (position > 0) {
        yield* Effect.sleep(LOAD_PAUSE);
      }
      const updates = (yield* estimateCollection(
        collection,
        lowest.get(collection.id),
        highest,
        confirmations,
      )).sort((a, b) => a.tokenId - b.tokenId);
      for (let index = 0; index < updates.length; index += WRITE_BATCH) {
        yield* writeSerials(updates.slice(index, index + WRITE_BATCH));
        yield* Effect.sleep(WRITE_PAUSE);
      }
      changed += updates.length;
    }
    return changed;
  },
);

/**
 * How far back a daily run looks for collections with new objekts:
 * a day, plus an hour of slack for a run that starts late.
 */
const DAILY_WINDOW = Duration.hours(25);

/**
 * How far back a daily run checks a digital collection's objekts: its own window and the one
 * before, so every new objekt is read by two runs and a serial the first one lost is written
 * again.
 */
const CHECK_WINDOW = Duration.hours(49);

/**
 * The stretch of mint time one statement reads when a run looks for new objekts.
 * Both windows are a whole number of these.
 */
const MINT_SLICE = Duration.hours(1);

/**
 * The collections with an objekt minted in the daily window before `now`, and each one's lowest
 * token id minted in the check window.
 */
const loadMinted = Effect.fn("loadMinted")(function* (now: number) {
  const db = yield* DatabaseIndexer;
  const slice = Duration.toMillis(MINT_SLICE);
  const lowest = new Map<string, number>();
  const minted = new Set<string>();
  for (
    let from = now - Duration.toMillis(CHECK_WINDOW);
    from < now;
    from += slice
  ) {
    const rows = yield* db
      .select({
        collectionId: objekts.collectionId,
        lowest: sql`min(${tokenId})`.mapWith(Number),
      })
      .from(objekts)
      .where(
        and(
          gt(objekts.mintedAt, new Date(from)),
          lte(objekts.mintedAt, new Date(from + slice)),
        ),
      )
      .groupBy(objekts.collectionId);
    for (const row of rows) {
      lowest.set(
        row.collectionId,
        Math.min(lowest.get(row.collectionId) ?? row.lowest, row.lowest),
      );
      if (from >= now - Duration.toMillis(DAILY_WINDOW)) {
        minted.add(row.collectionId);
      }
    }
  }

  const recent = [...minted];
  const refs: CollectionRef[] = [];
  for (let index = 0; index < recent.length; index += LOOKUP_BATCH) {
    refs.push(
      ...(yield* db
        .select(collectionColumns)
        .from(collections)
        .where(
          sql`${collections.id} = any(${sql.param(
            recent.slice(index, index + LOOKUP_BATCH),
          )}::text[])`,
        )),
    );
  }
  return { refs, lowest };
});

/**
 * Re-estimate every collection with an objekt minted in the last day: a digital one from its
 * lowest mint of the last two days up, any other whole.
 */
export const recomputeSerialsTask = {
  name: "recompute-serials",
  cron: "0 8 * * *",
  timezone: "Pacific/Auckland",
  runAtBoot: false,
  effect: Effect.gen(function* () {
    const started = Date.now();
    const { refs, lowest } = yield* loadMinted(started);
    const changed = yield* recomputeCollections(refs, lowest);
    yield* Effect.logInfo(
      `Recomputed serials for ${refs.length} collections: ${changed} changed in ${Math.round((Date.now() - started) / 1000)}s`,
    );
  }),
} satisfies ScheduledTask;
