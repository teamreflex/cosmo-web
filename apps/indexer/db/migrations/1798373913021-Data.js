/**
 * Which objekts of the 01 seasons are Reprint Series, as decided by apps/schedules'
 * decide-reprints. Only apps/schedules writes it.
 *
 * Deploy it before the apps/schedules release that runs the task.
 */
module.exports = class Data1798373913021 {
  name = "Data1798373913021";

  async up(db) {
    // the unique constraint keeps a spin from having two rewards
    await db.query(`
      CREATE TABLE IF NOT EXISTS "reprint_decision" (
        "token_id" varchar NOT NULL,
        "minted_at" timestamp with time zone NOT NULL,
        "is_reprint" boolean NOT NULL,
        "decided_by" varchar(8) NOT NULL,
        "como" integer NOT NULL,
        "spun_token_id" varchar,
        CONSTRAINT "PK_reprint_decision" PRIMARY KEY ("token_id"),
        CONSTRAINT "UQ_reprint_decision_spun_token_id" UNIQUE ("spun_token_id")
      );
    `);
    // the task continues from the newest mint it decided
    await db.query(
      `CREATE INDEX IF NOT EXISTS "idx_reprint_decision_minted_at" ON "reprint_decision" ("minted_at");`,
    );
  }

  async down(db) {
    await db.query(`DROP TABLE IF EXISTS "reprint_decision";`);
  }
};
