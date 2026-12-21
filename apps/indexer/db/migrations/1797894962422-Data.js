/**
 * Rebuilds two of objekt's owner indexes to hold every column a page of objekts shows, and drops
 * the vote amount index.
 *
 * On a large database run these by hand first with CREATE INDEX CONCURRENTLY and DROP INDEX
 * CONCURRENTLY, and let this migration apply as a no-op. A build takes minutes, and inside the
 * runner's single transaction it would lock objekt until the release commits.
 */
module.exports = class Data1797894962422 {
  name = "Data1797894962422";

  async up(db) {
    /**
     * A profile's objekts by arrival. It holds every column of objekt, so a page is read from the
     * index alone instead of visiting the table once per objekt.
     */
    await db.query(
      `CREATE INDEX IF NOT EXISTS "idx_objekt_owner_received" ON "objekt" ("owner", "received_at" DESC, "id") INCLUDE ("collection_id", "transferable", "serial", "minted_at");`,
    );
    await db.query(`DROP INDEX IF EXISTS "idx_objekt_owner_received_at";`);

    /**
     * An owner's copies of a collection, for the grid, grouped profiles and the sorts that keep a
     * collection's copies together. It too holds every column.
     */
    await db.query(
      `CREATE INDEX IF NOT EXISTS "idx_objekt_owner_collection" ON "objekt" ("owner", "collection_id") INCLUDE ("id", "serial", "transferable", "minted_at", "received_at");`,
    );
    await db.query(`DROP INDEX IF EXISTS "idx_objekt_owner_collection_incl";`);

    /**
     * Only a poll's top votes are read by amount. With this index the planner walks every poll's
     * votes from the largest down until it has enough from that poll, where idx_vote_poll finds
     * the poll's own votes to sort.
     */
    await db.query(`DROP INDEX IF EXISTS "IDX_701e95fc921b4ca38caa9a4a2c";`);
  }

  async down(db) {
    await db.query(
      `CREATE INDEX IF NOT EXISTS "IDX_701e95fc921b4ca38caa9a4a2c" ON "vote" ("amount");`,
    );
    await db.query(
      `CREATE INDEX IF NOT EXISTS "idx_objekt_owner_collection_incl" ON "objekt" ("owner", "collection_id") INCLUDE ("minted_at", "received_at", "transferable");`,
    );
    await db.query(`DROP INDEX IF EXISTS "idx_objekt_owner_collection";`);
    await db.query(
      `CREATE INDEX IF NOT EXISTS "idx_objekt_owner_received_at" ON "objekt" ("owner", "received_at" DESC, "id") INCLUDE ("collection_id", "transferable");`,
    );
    await db.query(`DROP INDEX IF EXISTS "idx_objekt_owner_received";`);
  }
};
