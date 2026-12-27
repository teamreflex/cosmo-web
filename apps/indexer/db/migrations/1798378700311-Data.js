/**
 * Records the COMO minted with an objekt on its mint's transfer: 0 when none was, which marks a
 * spin reward. It stays null on every other transfer and on the mints stored before this column.
 *
 * Deploy it before the apps/web and apps/schedules releases that read whole transfer rows.
 */
module.exports = class Data1798378700311 {
  name = "Data1798378700311";

  async up(db) {
    await db.query(`ALTER TABLE "transfer" ADD COLUMN IF NOT EXISTS "como" integer;`);
  }

  async down(db) {
    await db.query(`ALTER TABLE "transfer" DROP COLUMN IF EXISTS "como";`);
  }
};
