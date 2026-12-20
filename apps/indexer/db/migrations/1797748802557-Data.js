/**
 * Drops four indexes that no query reads or that another index covers, and adds one for
 * progress totals.
 *
 * Inside the runner's single transaction each drop locks its table against reads until the
 * release commits. On a large database run them by hand first with DROP INDEX CONCURRENTLY and
 * CREATE INDEX CONCURRENTLY, and let this migration apply as a no-op.
 */
module.exports = class Data1797748802557 {
  name = "Data1797748802557";

  async up(db) {
    // votes are read by poll, voter and position, never by time alone
    await db.query(`DROP INDEX IF EXISTS "IDX_41065267c13533592a24836335";`);

    /**
     * Nothing reads balances by amount. Indexing it would write every index of the table on
     * each balance change, because a row whose indexed column changes can't be a HOT update.
     */
    await db.query(`DROP INDEX IF EXISTS "IDX_d840d7bff36ad3e0d91ea8b680";`);

    // same columns as the unique constraint UQ_como_balance_owner_token_id, which serves its reads
    await db.query(`DROP INDEX IF EXISTS "IDX_como_balance_owner_token_id";`);

    /**
     * Counts the collections that progress totals include, per member, without reading the
     * table's wide rows.
     */
    await db.query(
      `CREATE INDEX IF NOT EXISTS "idx_collection_progress_totals" ON "collection" ("member", "class", "unobtainable");`,
    );

    // (member) alone, which idx_collection_progress_totals serves as its leading column
    await db.query(`DROP INDEX IF EXISTS "IDX_76242b6e82adf6f4ab4b388858";`);
  }

  async down(db) {
    await db.query(
      `CREATE INDEX IF NOT EXISTS "IDX_76242b6e82adf6f4ab4b388858" ON "collection" ("member");`,
    );
    await db.query(`DROP INDEX IF EXISTS "idx_collection_progress_totals";`);
    await db.query(
      `CREATE INDEX IF NOT EXISTS "IDX_como_balance_owner_token_id" ON "como_balance" ("owner", "token_id");`,
    );
    await db.query(
      `CREATE INDEX IF NOT EXISTS "IDX_d840d7bff36ad3e0d91ea8b680" ON "como_balance" ("amount");`,
    );
    await db.query(
      `CREATE INDEX IF NOT EXISTS "IDX_41065267c13533592a24836335" ON "vote" ("created_at");`,
    );
  }
};
