// Addresses.SPIN in @apollo/util
const SPIN = "0xd3d5f29881ad87bb10c1100e2c709c9596de345f";

/**
 * Adds transferable_count to collection_stats: each collection's transferable copies outside the
 * spin account, so the objekt dialog shows their share without counting every copy.
 *
 * Deploy it before the apps/web release that reads the column.
 *
 * The lock keeps writes off objekt until the release commits, so none can land between the count
 * and the triggers. The count reads every objekt, so it fills a temporary table before the column
 * is added, because adding it locks collection_stats against reads too.
 */
module.exports = class Data1797894862422 {
  name = "Data1797894862422";

  async up(db) {
    await db.query(`LOCK TABLE "objekt" IN SHARE ROW EXCLUSIVE MODE;`);
    await db.query(`
      CREATE TEMPORARY TABLE transferable_counts ON COMMIT DROP AS
      SELECT collection_id, count(*)::int AS transferable
      FROM objekt
      WHERE transferable AND owner <> '${SPIN}'
      GROUP BY collection_id;
    `);
    await db.query(
      `ALTER TABLE "collection_stats" ADD COLUMN IF NOT EXISTS "transferable_count" integer NOT NULL DEFAULT 0;`,
    );
    await db.query(`
      UPDATE collection_stats s
      SET transferable_count = coalesce(t.transferable, 0)
      FROM collection_stats k
      LEFT JOIN transferable_counts t USING (collection_id)
      WHERE k.collection_id = s.collection_id;
    `);

    await db.query(`
      CREATE OR REPLACE FUNCTION collection_stats_add(cid varchar, owner text, transferable boolean) RETURNS void
      LANGUAGE sql AS $$
        INSERT INTO collection_stats AS s (collection_id, objekt_count, spun_count, transferable_count)
        VALUES (cid, 1, (owner = '${SPIN}')::int, (transferable AND owner <> '${SPIN}')::int)
        ON CONFLICT (collection_id) DO UPDATE
        SET objekt_count = s.objekt_count + 1,
            spun_count = s.spun_count + EXCLUDED.spun_count,
            transferable_count = s.transferable_count + EXCLUDED.transferable_count;
      $$;
    `);
    await db.query(`
      CREATE OR REPLACE FUNCTION collection_stats_remove(cid varchar, owner text, transferable boolean) RETURNS void
      LANGUAGE plpgsql AS $$
      DECLARE remaining integer;
      BEGIN
        UPDATE collection_stats s
        SET objekt_count = s.objekt_count - 1,
            spun_count = s.spun_count - (owner = '${SPIN}')::int,
            transferable_count = s.transferable_count - (transferable AND owner <> '${SPIN}')::int
        WHERE s.collection_id = cid
        RETURNING s.objekt_count INTO remaining;
        IF remaining = 0 THEN
          DELETE FROM collection_stats WHERE collection_id = cid;
        END IF;
      END $$;
    `);
    await db.query(`
      CREATE OR REPLACE FUNCTION objekt_stats_insert() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM collection_stats_add(NEW.collection_id, NEW.owner, NEW.transferable);
        RETURN NULL;
      END $$;
    `);
    await db.query(`
      CREATE OR REPLACE FUNCTION objekt_stats_update() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.collection_id = NEW.collection_id THEN
          UPDATE collection_stats
          SET spun_count = spun_count + (NEW.owner = '${SPIN}')::int - (OLD.owner = '${SPIN}')::int,
              transferable_count = transferable_count
                + (NEW.transferable AND NEW.owner <> '${SPIN}')::int
                - (OLD.transferable AND OLD.owner <> '${SPIN}')::int
          WHERE collection_id = NEW.collection_id;
        ELSE
          PERFORM collection_stats_remove(OLD.collection_id, OLD.owner, OLD.transferable);
          PERFORM collection_stats_add(NEW.collection_id, NEW.owner, NEW.transferable);
        END IF;
        RETURN NULL;
      END $$;
    `);
    await db.query(`
      CREATE OR REPLACE FUNCTION objekt_stats_delete() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM collection_stats_remove(OLD.collection_id, OLD.owner, OLD.transferable);
        RETURN NULL;
      END $$;
    `);
    await db.query(
      `DROP FUNCTION IF EXISTS collection_stats_add(varchar, text);`,
    );
    await db.query(
      `DROP FUNCTION IF EXISTS collection_stats_remove(varchar, text);`,
    );

    // the WHEN clause skips the function for the transfers that change none of the counts
    await db.query(`
      CREATE OR REPLACE TRIGGER "objekt_stats_update"
      AFTER UPDATE OF "owner", "collection_id", "transferable" ON "objekt"
      FOR EACH ROW
      WHEN (
        (OLD.owner = '${SPIN}') IS DISTINCT FROM (NEW.owner = '${SPIN}')
        OR OLD.collection_id IS DISTINCT FROM NEW.collection_id
        OR OLD.transferable IS DISTINCT FROM NEW.transferable
      )
      EXECUTE FUNCTION objekt_stats_update();
    `);
  }

  async down(db) {
    await db.query(`
      CREATE OR REPLACE FUNCTION collection_stats_add(cid varchar, owner text) RETURNS void
      LANGUAGE sql AS $$
        INSERT INTO collection_stats AS s (collection_id, objekt_count, spun_count)
        VALUES (cid, 1, (owner = '${SPIN}')::int)
        ON CONFLICT (collection_id) DO UPDATE
        SET objekt_count = s.objekt_count + 1,
            spun_count = s.spun_count + EXCLUDED.spun_count;
      $$;
    `);
    await db.query(`
      CREATE OR REPLACE FUNCTION collection_stats_remove(cid varchar, owner text) RETURNS void
      LANGUAGE plpgsql AS $$
      DECLARE remaining integer;
      BEGIN
        UPDATE collection_stats
        SET objekt_count = objekt_count - 1,
            spun_count = spun_count - (owner = '${SPIN}')::int
        WHERE collection_id = cid
        RETURNING objekt_count INTO remaining;
        IF remaining = 0 THEN
          DELETE FROM collection_stats WHERE collection_id = cid;
        END IF;
      END $$;
    `);
    await db.query(`
      CREATE OR REPLACE FUNCTION objekt_stats_insert() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM collection_stats_add(NEW.collection_id, NEW.owner);
        RETURN NULL;
      END $$;
    `);
    await db.query(`
      CREATE OR REPLACE FUNCTION objekt_stats_update() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.collection_id = NEW.collection_id THEN
          UPDATE collection_stats
          SET spun_count = spun_count + (NEW.owner = '${SPIN}')::int - (OLD.owner = '${SPIN}')::int
          WHERE collection_id = NEW.collection_id;
        ELSE
          PERFORM collection_stats_remove(OLD.collection_id, OLD.owner);
          PERFORM collection_stats_add(NEW.collection_id, NEW.owner);
        END IF;
        RETURN NULL;
      END $$;
    `);
    await db.query(`
      CREATE OR REPLACE FUNCTION objekt_stats_delete() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM collection_stats_remove(OLD.collection_id, OLD.owner);
        RETURN NULL;
      END $$;
    `);
    await db.query(
      `DROP FUNCTION IF EXISTS collection_stats_add(varchar, text, boolean);`,
    );
    await db.query(
      `DROP FUNCTION IF EXISTS collection_stats_remove(varchar, text, boolean);`,
    );
    await db.query(`
      CREATE OR REPLACE TRIGGER "objekt_stats_update" AFTER UPDATE OF "owner", "collection_id" ON "objekt"
      FOR EACH ROW
      WHEN (
        (OLD.owner = '${SPIN}') IS DISTINCT FROM (NEW.owner = '${SPIN}')
        OR OLD.collection_id IS DISTINCT FROM NEW.collection_id
      )
      EXECUTE FUNCTION objekt_stats_update();
    `);
    await db.query(
      `ALTER TABLE "collection_stats" DROP COLUMN IF EXISTS "transferable_count";`,
    );
  }
};
