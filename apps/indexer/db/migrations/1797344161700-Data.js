module.exports = class Data1797344161700 {
  name = "Data1797344161700";

  async up(db) {
    /**
     * the third-party transfer feed pages every transfer oldest first, from a (timestamp, id) cursor.
     * transfer ids are random, so without this nothing orders the table and each page scans all of it.
     * on a large database build it by hand with CONCURRENTLY first, so this applies as a no-op.
     */
    await db.query(
      `CREATE INDEX IF NOT EXISTS "idx_transfer_timestamp_id" ON "transfer" ("timestamp", "id");`,
    );
  }

  async down(db) {
    await db.query(`DROP INDEX IF EXISTS "idx_transfer_timestamp_id";`);
  }
};
