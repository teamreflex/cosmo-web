/**
 * Drops objekt's (collection_id, owner) index, which no query reads. A collection's counts come
 * from collection_stats, and an owner's copies of a collection from idx_objekt_owner_collection.
 *
 * On a large database run it by hand first with DROP INDEX CONCURRENTLY, and let this migration
 * apply as a no-op.
 */
module.exports = class Data1797972386313 {
  name = "Data1797972386313";

  async up(db) {
    await db.query(`DROP INDEX IF EXISTS "idx_objekt_collection_owner_incl";`);
  }

  async down(db) {
    await db.query(
      `CREATE INDEX IF NOT EXISTS "idx_objekt_collection_owner_incl" ON "objekt" ("collection_id", "owner") INCLUDE ("transferable");`,
    );
  }
};
