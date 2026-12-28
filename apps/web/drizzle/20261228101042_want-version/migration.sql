CREATE TYPE "objekt_version" AS ENUM('original', 'reprint');--> statement-breakpoint
ALTER TABLE "trade_listing_want_options" ADD COLUMN "version" "objekt_version";--> statement-breakpoint
ALTER TABLE "trade_listing_wants" ADD COLUMN "version" "objekt_version";--> statement-breakpoint
ALTER TABLE "trade_listing_wants" DROP CONSTRAINT "trade_listing_wants_shape_chk", ADD CONSTRAINT "trade_listing_wants_shape_chk" CHECK (CASE "kind"
        WHEN 'exact' THEN coalesce("count", 0) > 0 AND num_nulls("slug", "artist", "member", "members", "season", "class", "on_offline", "collection_no") = 0 AND cardinality("members") > 0 AND num_nonnulls("amount", "currency") = 0
        WHEN 'range' THEN coalesce("count", 0) > 0 AND num_nonnulls("slug", "artist", "member", "members", "season", "class", "on_offline", "collection_no", "amount", "currency") = 0
        WHEN 'choice' THEN coalesce("count", 0) > 0 AND num_nonnulls("version", "slug", "artist", "member", "members", "season", "class", "on_offline", "collection_no", "amount", "currency") = 0
        ELSE coalesce("amount", 1) > 0 AND "currency" IS NOT NULL AND num_nonnulls("count", "version", "slug", "artist", "member", "members", "season", "class", "on_offline", "collection_no") = 0
      END);