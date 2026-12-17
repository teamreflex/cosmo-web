module.exports = class Data1797440000000 {
  name = "Data1797440000000";

  async up(db) {
    /**
     * a profile's count, its grouped view and its sorts by a collection column read every
     * collection an owner holds with its copies.
     * one owner's rows are scattered across the table, so a large account cost a page read per
     * collection, seconds on a cold cache.
     * with copies in the index those reads never visit the table.
     * it has the key of idx_collection_owner_progress, which it replaces.
     * on a large database build it and drop the old one by hand with CONCURRENTLY first, so this
     * applies as a no-op.
     */
    await db.query(
      `CREATE INDEX IF NOT EXISTS "idx_collection_owner_copies" ON "collection_owner" ("owner", "collection_id") INCLUDE ("copies");`,
    );
    await db.query(`DROP INDEX IF EXISTS "idx_collection_owner_progress";`);
  }

  async down(db) {
    await db.query(
      `CREATE INDEX IF NOT EXISTS "idx_collection_owner_progress" ON "collection_owner" ("owner", "collection_id");`,
    );
    await db.query(`DROP INDEX IF EXISTS "idx_collection_owner_copies";`);
  }
};
