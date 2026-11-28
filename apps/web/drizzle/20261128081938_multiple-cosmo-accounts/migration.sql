ALTER TYPE "cosmo_link_reason" ADD VALUE 'user-unlinked';--> statement-breakpoint
ALTER TABLE "cosmo_account" ADD COLUMN "is_primary" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- every existing link becomes its user's primary, before the unique index below validates it
UPDATE "cosmo_account" SET "is_primary" = true WHERE "user_id" IS NOT NULL;--> statement-breakpoint
DROP INDEX "cosmo_account_user_id_unique_idx";--> statement-breakpoint
CREATE INDEX "cosmo_account_user_id_idx" ON "cosmo_account" ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cosmo_account_primary_idx" ON "cosmo_account" ("user_id") WHERE "is_primary";
