ALTER TABLE "trade_listing_want_options" ADD COLUMN "collection_no" varchar(8);--> statement-breakpoint
ALTER TABLE "trade_listing_wants" ADD COLUMN "collection_no" varchar(8);--> statement-breakpoint
ALTER TABLE "trade_offer_items" ADD COLUMN "collection_no" varchar(8);--> statement-breakpoint
ALTER TABLE "trade_offers" ADD COLUMN "collection_nos" varchar(8)[] DEFAULT '{}'::varchar(8)[] NOT NULL;--> statement-breakpoint
-- a slug is slugifyObjekt("<Season> <Member> <CollectionNo>"), so its last segment is the number lowercased
UPDATE "trade_listing_want_options" SET "collection_no" = upper(substring("slug" from '[^-]+$'));--> statement-breakpoint
UPDATE "trade_listing_wants" SET "collection_no" = upper(substring("slug" from '[^-]+$')) WHERE "kind" = 'exact';--> statement-breakpoint
UPDATE "trade_offer_items" SET "collection_no" = upper(substring("slug" from '[^-]+$')) WHERE "kind" = 'objekt';--> statement-breakpoint
UPDATE "trade_offers" SET "collection_nos" = ARRAY(SELECT DISTINCT upper(substring(s from '[^-]+$')) FROM unnest("slugs") AS s) WHERE "kind" = 'listing' AND cardinality("slugs") > 0;--> statement-breakpoint
ALTER TABLE "trade_listing_want_options" ALTER COLUMN "collection_no" SET NOT NULL;--> statement-breakpoint
DROP INDEX "trade_offers_feed_filters_idx";--> statement-breakpoint
CREATE INDEX "trade_offers_feed_filters_idx" ON "trade_offers" USING gin ("slugs","artists","seasons","members","classes","on_offlines","collection_nos") WHERE "kind" = 'listing' AND "status" = 'open';--> statement-breakpoint
ALTER TABLE "trade_listing_wants" DROP CONSTRAINT "trade_listing_wants_shape_chk", ADD CONSTRAINT "trade_listing_wants_shape_chk" CHECK (CASE "kind"
        WHEN 'exact' THEN coalesce("count", 0) > 0 AND num_nulls("slug", "artist", "member", "season", "class", "on_offline", "collection_no") = 0 AND num_nonnulls("amount", "currency") = 0
        WHEN 'range' THEN coalesce("count", 0) > 0 AND num_nonnulls("slug", "artist", "member", "season", "class", "on_offline", "collection_no", "amount", "currency") = 0
        WHEN 'choice' THEN coalesce("count", 0) > 0 AND num_nonnulls("slug", "artist", "member", "season", "class", "on_offline", "collection_no", "amount", "currency") = 0
        ELSE coalesce("amount", 1) > 0 AND "currency" IS NOT NULL AND num_nonnulls("count", "slug", "artist", "member", "season", "class", "on_offline", "collection_no") = 0
      END);--> statement-breakpoint
ALTER TABLE "trade_offer_items" DROP CONSTRAINT "trade_offer_items_objekt_chk", ADD CONSTRAINT "trade_offer_items_objekt_chk" CHECK (CASE "kind" WHEN 'objekt' THEN num_nulls("token_id", "slug", "artist", "member", "season", "class", "on_offline", "collection_no") = 0 AND num_nonnulls("amount", "currency", "method", "marked_paid_at", "confirmed_at") = 0 ELSE num_nonnulls("token_id", "slug", "artist", "member", "season", "class", "on_offline", "collection_no", "transferred_at", "tx_hash") = 0 AND coalesce("amount", 0) > 0 AND "currency" IS NOT NULL AND NOT "live" END);
