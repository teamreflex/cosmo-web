/**
 * Autovacuum settings for the tables the processor and its triggers rewrite constantly, whose
 * visibility maps go stale under the server defaults. docs/migrations.md gives the reason for
 * each value.
 *
 * Every statement only sets storage parameters, so it changes nothing on a database that already
 * has them.
 */
module.exports = class Data1797695913022 {
  name = "Data1797695913022";

  async up(db) {
    /**
     * a vacuum of objekt reads every one of its indexes, so the cost delay and limit pace it at
     * about 5,000 page reads a second.
     */
    await db.query(`
      ALTER TABLE "objekt" SET (
        autovacuum_vacuum_scale_factor = 0,
        autovacuum_vacuum_threshold = 100000,
        autovacuum_vacuum_insert_scale_factor = 0,
        autovacuum_vacuum_insert_threshold = 100000,
        autovacuum_analyze_scale_factor = 0,
        autovacuum_analyze_threshold = 50000,
        autovacuum_vacuum_cost_delay = 10,
        autovacuum_vacuum_cost_limit = 100
      );
    `);

    // transfer's rows are written once, so its vacuum has no index pass to pace
    await db.query(`
      ALTER TABLE "transfer" SET (
        autovacuum_vacuum_scale_factor = 0,
        autovacuum_vacuum_threshold = 100000,
        autovacuum_vacuum_insert_scale_factor = 0,
        autovacuum_vacuum_insert_threshold = 100000,
        autovacuum_analyze_scale_factor = 0,
        autovacuum_analyze_threshold = 50000,
        autovacuum_vacuum_cost_delay = 0
      );
    `);

    await db.query(`
      ALTER TABLE "collection" SET (
        autovacuum_vacuum_scale_factor = 0.01,
        autovacuum_analyze_scale_factor = 0.01
      );
    `);

    // an analyze reads the whole outbox, so it waits for far more changes than a vacuum does
    await db.query(`
      ALTER TABLE "list_event_outbox" SET (
        autovacuum_vacuum_scale_factor = 0,
        autovacuum_vacuum_threshold = 500,
        autovacuum_analyze_scale_factor = 0,
        autovacuum_analyze_threshold = 50000
      );
    `);

    // the low threshold keeps reads through idx_collection_owner_copies off the table
    await db.query(`
      ALTER TABLE "collection_owner" SET (
        autovacuum_vacuum_scale_factor = 0,
        autovacuum_vacuum_threshold = 10000,
        autovacuum_vacuum_insert_scale_factor = 0,
        autovacuum_vacuum_insert_threshold = 10000,
        autovacuum_vacuum_cost_delay = 10,
        autovacuum_vacuum_cost_limit = 100
      );
    `);

    // no query reads more than a top 25 from it index-only, so its vacuums only bound index bloat
    await db.query(`
      ALTER TABLE "progress_leaderboard" SET (
        autovacuum_vacuum_scale_factor = 0,
        autovacuum_vacuum_threshold = 100000,
        autovacuum_vacuum_insert_scale_factor = 0,
        autovacuum_vacuum_insert_threshold = 100000,
        autovacuum_vacuum_cost_delay = 10,
        autovacuum_vacuum_cost_limit = 100
      );
    `);
  }

  async down(db) {
    await db.query(`
      ALTER TABLE "objekt" RESET (
        autovacuum_vacuum_scale_factor,
        autovacuum_vacuum_threshold,
        autovacuum_vacuum_insert_scale_factor,
        autovacuum_vacuum_insert_threshold,
        autovacuum_analyze_scale_factor,
        autovacuum_analyze_threshold,
        autovacuum_vacuum_cost_delay,
        autovacuum_vacuum_cost_limit
      );
    `);
    await db.query(`
      ALTER TABLE "transfer" RESET (
        autovacuum_vacuum_scale_factor,
        autovacuum_vacuum_threshold,
        autovacuum_vacuum_insert_scale_factor,
        autovacuum_vacuum_insert_threshold,
        autovacuum_analyze_scale_factor,
        autovacuum_analyze_threshold,
        autovacuum_vacuum_cost_delay
      );
    `);
    await db.query(`
      ALTER TABLE "collection" RESET (
        autovacuum_vacuum_scale_factor,
        autovacuum_analyze_scale_factor
      );
    `);
    await db.query(`
      ALTER TABLE "list_event_outbox" RESET (
        autovacuum_vacuum_scale_factor,
        autovacuum_vacuum_threshold,
        autovacuum_analyze_scale_factor,
        autovacuum_analyze_threshold
      );
    `);
    await db.query(`
      ALTER TABLE "collection_owner" RESET (
        autovacuum_vacuum_scale_factor,
        autovacuum_vacuum_threshold,
        autovacuum_vacuum_insert_scale_factor,
        autovacuum_vacuum_insert_threshold,
        autovacuum_vacuum_cost_delay,
        autovacuum_vacuum_cost_limit
      );
    `);

    // back to the values progress_leaderboard is created with
    await db.query(`
      ALTER TABLE "progress_leaderboard" SET (
        autovacuum_vacuum_threshold = 10000,
        autovacuum_vacuum_insert_threshold = 10000
      );
    `);
    await db.query(`
      ALTER TABLE "progress_leaderboard" RESET (
        autovacuum_vacuum_cost_delay,
        autovacuum_vacuum_cost_limit
      );
    `);
  }
};
