ALTER TABLE "trade_listing_wants" ADD COLUMN "needed" smallint;--> statement-breakpoint
ALTER TABLE "trade_offer_items" ADD COLUMN "want_id" bigint;--> statement-breakpoint
CREATE INDEX "trade_offer_items_want_idx" ON "trade_offer_items" ("want_id") WHERE "want_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "trade_offer_items" ADD CONSTRAINT "trade_offer_items_want_id_trade_listing_wants_id_fkey" FOREIGN KEY ("want_id") REFERENCES "trade_listing_wants"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "trade_listing_wants" ADD CONSTRAINT "trade_listing_wants_needed_chk" CHECK ("needed" IS NULL OR ("kind" <> 'payment' AND "needed" > 0 AND "needed" % "count" = 0));--> statement-breakpoint
ALTER TABLE "trade_offer_items" ADD CONSTRAINT "trade_offer_items_want_chk" CHECK ("want_id" IS NULL OR ("kind" = 'objekt' AND "sender" = 'to'));