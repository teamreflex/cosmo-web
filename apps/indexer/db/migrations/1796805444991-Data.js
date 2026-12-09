module.exports = class Data1796805444991 {
  name = "Data1796805444991";

  async up(db) {
    /**
     * the serials panel reads one serial of a collection and the nearest serials on either side.
     * without this the planner walks the serial index across every collection until it meets one
     * of this collection's rows, which takes seconds for a large collection.
     * on a large database build it by hand with CONCURRENTLY first, so this applies as a no-op.
     */
    await db.query(
      `CREATE INDEX IF NOT EXISTS "idx_objekt_collection_serial" ON "objekt" ("collection_id", "serial");`,
    );
  }

  async down(db) {
    await db.query(`DROP INDEX IF EXISTS "idx_objekt_collection_serial";`);
  }
};
