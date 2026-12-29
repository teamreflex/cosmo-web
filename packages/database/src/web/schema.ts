import { objektVersions } from "@apollo/cosmo/reprints";
import { inArray, isNull, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  bigserial,
  boolean,
  bytea,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  serial,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { user } from "../auth";
import { citext, createdAt, createdTimestamp } from "../custom";
import {
  type CosmoGravityType,
  cosmoLinkEvents,
  cosmoLinkReasons,
  type CosmoPollType,
  endedStatuses,
  type EventTypeKey,
  feedbackRatings,
  feedbackRoles,
  listingOfferModes,
  listingStatuses,
  notificationTypes,
  paymentMethods,
  reportStatuses,
  reportTargetTypes,
  type StaffAuditAction,
  type StaffAuditDetail,
  type StaffAuditTargetType,
  type StoredReportReason,
  tradeCancellers,
  type TradeEvent,
  tradeItemKinds,
  tradeMessageKinds,
  tradeOfferKinds,
  tradeOfferStatuses,
  tradeSides,
  tradeStatuses,
  tradeWantKinds,
} from "./types";

export * from "../auth";

export const listType = pgEnum("list_type", ["regular", "have", "want", "sale"]);
export const notificationType = pgEnum("notification_type", notificationTypes);
export const binderLayout = pgEnum("binder_layout", ["3x3", "2x2", "4x3"]);
export const reportTargetType = pgEnum("report_target_type", reportTargetTypes);
export const reportStatus = pgEnum("report_status", reportStatuses);
export const cosmoLinkEvent = pgEnum("cosmo_link_event", cosmoLinkEvents);
export const cosmoLinkReason = pgEnum("cosmo_link_reason", cosmoLinkReasons);
export const tradeOfferKind = pgEnum("trade_offer_kind", tradeOfferKinds);
export const tradeOfferStatus = pgEnum("trade_offer_status", tradeOfferStatuses);
export const tradeSide = pgEnum("trade_side", tradeSides);
export const tradeCanceller = pgEnum("trade_canceller", tradeCancellers);
export const tradeItemKind = pgEnum("trade_item_kind", tradeItemKinds);
export const tradeWantKind = pgEnum("trade_want_kind", tradeWantKinds);

export const objektVersion = pgEnum("objekt_version", objektVersions);
export const tradeMessageKind = pgEnum("trade_message_kind", tradeMessageKinds);
export const listingOfferMode = pgEnum("listing_offer_mode", listingOfferModes);
export const paymentMethod = pgEnum("payment_method", paymentMethods);
export const feedbackRating = pgEnum("feedback_rating", feedbackRatings);
export const feedbackRole = pgEnum("feedback_role", feedbackRoles);

export const cosmoAccounts = pgTable(
  "cosmo_account",
  {
    id: serial("id").primaryKey(),
    cosmoId: integer("cosmo_id"),
    username: citext("username", { length: 24 }).notNull(),
    address: citext("address", { length: 42 }).notNull(),
    polygonAddress: citext("polygon_address", { length: 42 }).default(sql`NULL`),
    abstractAddress: citext("abstract_address", { length: 42 }).default(sql`NULL`),
    userId: text("user_id").default(sql`NULL`),
    isPrimary: boolean("is_primary").notNull().default(false),
  },
  (t) => [
    uniqueIndex("cosmo_account_address_idx").on(t.address),
    index("cosmo_account_polygon_address_idx").on(t.polygonAddress),
    index("cosmo_account_abstract_address_idx").on(t.abstractAddress),
    index("cosmo_account_cosmo_id_idx").on(t.cosmoId),
    uniqueIndex("cosmo_account_username_address_idx").on(t.username, t.address),
    index("cosmo_account_user_id_idx").on(t.userId),
    // a user has at most one primary link
    uniqueIndex("cosmo_account_primary_idx")
      .on(t.userId)
      .where(sql`${t.isPrimary}`),
    /**
     * Serves searchCosmoAccounts' prefix search. LIKE on citext can't use a
     * btree, and text_pattern_ops orders bytewise so a prefix is a range scan.
     */
    index("cosmo_account_username_prefix_idx").on(sql`lower(${t.username}::text) text_pattern_ops`),
  ],
);

export const cosmoAccountChanges = pgTable("cosmo_account_changes", {
  address: citext("address", { length: 42 }).notNull(),
  username: citext("username", { length: 24 }).notNull(),
  createdAt: timestamp("created_at", { mode: "string" }).notNull().defaultNow(),
});

/**
 * Append-only history of COSMO links: a row each time an address is linked to
 * or unlinked from a user, written in the transaction that changes
 * `cosmo_account.user_id`, which stays the current link. `user_id` has no
 * foreign key, so the rows outlive deleted accounts.
 */
export const cosmoLinkAudit = pgTable(
  "cosmo_link_audit",
  {
    id: serial("id").primaryKey(),
    createdAt,
    cosmoAccountId: integer("cosmo_account_id")
      .notNull()
      .references(() => cosmoAccounts.id),
    userId: text("user_id").notNull(),
    event: cosmoLinkEvent("event").notNull(),
    reason: cosmoLinkReason("reason").notNull(),
  },
  (t) => [
    index("cosmo_link_audit_cosmo_account_idx").on(t.cosmoAccountId, t.id),
    index("cosmo_link_audit_user_idx").on(t.userId, t.id),
    // verifying only links and deleting only unlinks
    check(
      "cosmo_link_audit_event_chk",
      sql`(${t.reason} <> 'verified' OR ${t.event} = 'linked') AND (${t.reason} <> 'account-deleted' OR ${t.event} = 'unlinked')`,
    ),
  ],
);

export const lockedObjekts = pgTable(
  "locked_objekts",
  {
    id: serial("id").primaryKey(),
    address: citext("address", { length: 42 }).notNull(),
    tokenId: integer("tokenId").notNull(),
    // always true: the row is the lock, and unlocking deletes it
    locked: boolean("locked").notNull(),
  },
  (t) => [uniqueIndex("address_token_idx").on(t.address, t.tokenId)],
);

export const pins = pgTable(
  "pins",
  {
    id: serial("id").primaryKey(),
    address: citext("address", { length: 42 }).notNull(),
    tokenId: integer("token_id"),
    binderId: uuid("binder_id").references(() => binders.id, {
      onDelete: "cascade",
    }),
    position: integer("position").notNull().default(0),
  },
  (t) => [
    index("pins_token_id_idx").on(t.tokenId),
    index("pins_address_position_idx").on(t.address, t.position),
    uniqueIndex("pins_address_binder_idx").on(t.address, t.binderId),
    // binder deletes cascade to their pins, and the pin cache keys they bust are read by binder
    index("pins_binder_id_idx")
      .on(t.binderId)
      .where(sql`${t.binderId} IS NOT NULL`),
    check("pins_target_chk", sql`num_nonnulls(${t.tokenId}, ${t.binderId}) = 1`),
  ],
);

export const objektLists = pgTable(
  "objekt_lists",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    createdAt,
    userId: text("user_id")
      .notNull()
      .references(() => user.id, {
        onDelete: "cascade",
      }),
    name: varchar("name", { length: 24 }).notNull(),
    slug: citext("slug", { length: 24 }).notNull(),
    currency: varchar("currency", { length: 3 }),
    type: listType("type").notNull().default("regular"),
    discoverable: boolean("discoverable").notNull().default(false),
    description: text("description"),
    linkedWantListId: uuid("linked_want_list_id").references((): AnyPgColumn => objektLists.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    uniqueIndex("objekt_lists_user_slug_idx").on(t.userId, t.slug),
    index("objekt_lists_trade_active_idx")
      .on(t.type, t.userId)
      .where(sql`type IN ('have', 'want') AND discoverable = true`),
    uniqueIndex("objekt_lists_linked_want_list_idx")
      .on(t.linkedWantListId)
      .where(sql`linked_want_list_id IS NOT NULL`),
    check(
      "objekt_lists_currency_type_chk",
      sql`(${t.type} = 'sale') = (${t.currency} IS NOT NULL)`,
    ),
  ],
);

export const objektListEntries = pgTable(
  "objekt_list_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    createdAt,
    objektListId: uuid("objekt_list_id")
      .notNull()
      .references(() => objektLists.id, {
        onDelete: "cascade",
      }),
    collectionId: varchar("collection_id", { length: 36 }).notNull(), // slug: atom01-jinsoul-101z
    tokenId: text("token_id"),
    quantity: integer("quantity").notNull().default(1),
    price: real("price"),
    verifiedAt: timestamp("verified_at", { mode: "string" }),
  },
  (t) => [
    // leading column serves entry lookups, created_at serves newest-n shelf previews
    index("objekt_list_entries_list_created_idx").on(t.objektListId, t.createdAt),
    index("objekt_list_entries_collection_id_idx").on(t.collectionId),
    // covers the market and price stats aggregates, which read only priced listings
    index("objekt_list_entries_priced_idx")
      .on(t.objektListId, t.collectionId, t.price, t.createdAt)
      .where(sql`${t.tokenId} IS NOT NULL AND ${t.price} IS NOT NULL`),
    uniqueIndex("objekt_list_entries_token_list_unique_idx")
      .on(t.tokenId, t.objektListId)
      .where(sql`${t.tokenId} IS NOT NULL`),
  ],
);

export const binders = pgTable(
  "binders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    createdAt,
    updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, {
        onDelete: "cascade",
      }),
    name: varchar("name", { length: 24 }).notNull(),
    slug: citext("slug", { length: 24 }).notNull(),
    layout: binderLayout("layout").notNull(),
    colour: varchar("colour", { length: 7 }).notNull(),
    pageCount: integer("page_count").notNull().default(1),
    // null falls back to the page 1 collage
    coverTokenId: integer("cover_token_id"),
  },
  (t) => [
    uniqueIndex("binders_user_slug_idx").on(t.userId, t.slug),
    check("binders_colour_chk", sql`${t.colour} ~ '^#[0-9a-fA-F]{6}$'`),
    check("binders_page_count_chk", sql`${t.pageCount} >= 1`),
  ],
);

export const binderEntries = pgTable(
  "binder_entries",
  {
    binderId: uuid("binder_id")
      .notNull()
      .references(() => binders.id, {
        onDelete: "cascade",
      }),
    // zero-based page and slot, slot counts row by row within the layout
    page: integer("page").notNull(),
    slot: integer("slot").notNull(),
    tokenId: integer("token_id").notNull(),
    placedAt: createdTimestamp("placed_at"),
  },
  (t) => [
    primaryKey({ columns: [t.binderId, t.page, t.slot] }),
    uniqueIndex("binder_entries_binder_token_idx").on(t.binderId, t.tokenId),
    // serves the outbox drain
    index("binder_entries_token_id_idx").on(t.tokenId),
    check("binder_entries_page_chk", sql`${t.page} >= 0`),
    check("binder_entries_slot_chk", sql`${t.slot} >= 0`),
  ],
);

/**
 * One row per event. Subject columns are nullable so a future type can do
 * without a list or an actor; the check says which ones each type requires.
 * The bell groups rows into bursts when it reads them.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    createdAt: timestamp("created_at", { mode: "date", withTimezone: true }).notNull().defaultNow(),
    // better-auth ids are 32 characters
    userId: varchar("user_id", { length: 32 })
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: notificationType("type").notNull(),
    readAt: timestamp("read_at", { mode: "date", withTimezone: true }),
    // deleting the actor's account removes what they caused
    actorId: varchar("actor_id", { length: 32 }).references(() => user.id, {
      onDelete: "cascade",
    }),
    listId: uuid("list_id").references(() => objektLists.id, {
      onDelete: "cascade",
    }),
    collectionId: varchar("collection_id", { length: 36 }), // slug: atom01-jinsoul-101z
    // the trade or listing a trade notification is about
    offerId: uuid("offer_id").references(() => tradeOffers.id, {
      onDelete: "cascade",
    }),
    // the token a token event or a closed listing is about
    tokenId: integer("token_id"),
    // when send-notification-emails claimed the row, whether or not it mailed it
    emailedAt: timestamp("emailed_at", { mode: "date", withTimezone: true }),
  },
  (t) => [
    /**
     * The bell's pages, a backward scan for `order by created_at desc, id desc`.
     * One job's rows share `created_at`, so `id` breaks the keyset ties.
     */
    index("notifications_user_created_idx").on(t.userId, t.createdAt, t.id),
    // the polled unread badge reads only unread rows
    index("notifications_user_unread_idx").on(t.userId, t.createdAt).where(isNull(t.readAt)),
    // send-notification-emails scans only the rows it hasn't claimed
    index("notifications_email_pending_idx").on(t.createdAt).where(isNull(t.emailedAt)),
    /**
     * An actor re-adding a collection never notifies the same user twice.
     * Leading with the actor serves the cascade when their account is deleted.
     */
    uniqueIndex("notifications_trade_dedup_idx")
      .on(t.actorId, t.userId, t.type, t.collectionId)
      .where(inArray(t.type, ["trade_have", "trade_want"])),
    // serves the cascade when the list is deleted
    index("notifications_list_idx").on(t.listId),
    // serves the cascade when the trade or listing is deleted
    index("notifications_offer_idx").on(t.offerId),
    /**
     * Names only the list-match values, so it can be added in the release
     * that adds the trade values (a new enum value is unusable until the
     * transaction that added it commits).
     */
    check(
      "notifications_subject_chk",
      sql`CASE WHEN ${t.type} IN ('trade_have', 'trade_want') THEN num_nonnulls(${t.actorId}, ${t.listId}, ${t.collectionId}) = 3 AND ${t.offerId} IS NULL AND ${t.tokenId} IS NULL ELSE ${t.offerId} IS NOT NULL AND ${t.listId} IS NULL AND ${t.collectionId} IS NULL END`,
    ),
  ],
);

/**
 * Named cursor for the indexer outbox drain. The drain locks the row, then
 * advances `seq` inside the same transaction as the entry deletes, so a crash
 * or an overlapping run cannot replay already-applied outbox rows.
 * `chain_time` is the newest chain timestamp among the drained rows, whether
 * or not they changed anything; null until the first drain records one.
 */
export const listDrainCursor = pgTable("list_drain_cursor", {
  name: text("name").primaryKey(),
  seq: bigint("seq", { mode: "bigint" }).notNull(),
  chainTime: timestamp("chain_time", { mode: "date", withTimezone: true }),
});

export const eras = pgTable(
  "eras",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    createdAt,
    slug: citext("slug", { length: 64 }).notNull().unique(),
    name: varchar("name", { length: 128 }).notNull(),
    description: text("description"),
    artist: varchar("artist", { length: 32 }).notNull(),
    spotifyAlbumId: varchar("spotify_album_id", { length: 64 }),
    spotifyAlbumArt: varchar("spotify_album_art", { length: 255 }),
    imageUrl: varchar("image_url", { length: 255 }),
    dominantColor: varchar("dominant_color", { length: 16 }),
    startDate: timestamp("start_date", { mode: "date" }),
    endDate: timestamp("end_date", { mode: "date" }),
  },
  (t) => [index("eras_artist_idx").on(t.artist), index("eras_created_at_idx").on(t.createdAt)],
);

export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    createdAt,
    eraId: uuid("era_id")
      .notNull()
      .references(() => eras.id, { onDelete: "cascade" }),
    slug: citext("slug", { length: 64 }).notNull().unique(),
    name: varchar("name", { length: 128 }).notNull(),
    description: text("description"),
    artist: varchar("artist", { length: 32 }).notNull(),
    eventType: varchar("event_type", { length: 32 }).notNull().$type<EventTypeKey>(),
    twitterUrl: varchar("twitter_url", { length: 255 }),
    discordUrl: varchar("discord_url", { length: 255 }),
    startDate: timestamp("start_date", { mode: "date", withTimezone: true }),
    endDate: timestamp("end_date", { mode: "date", withTimezone: true }),
    imageUrl: varchar("image_url", { length: 255 }),
    dominantColor: varchar("dominant_color", { length: 16 }),
    seasons: jsonb("seasons").$type<string[]>().notNull().default([]),
  },
  (t) => [
    index("events_artist_idx").on(t.artist),
    index("events_era_idx").on(t.eraId),
    index("events_created_at_idx").on(t.createdAt),
    index("events_start_date_idx").on(t.startDate),
  ],
);

export const collectionData = pgTable(
  "collection_data",
  {
    id: serial("id").primaryKey(),
    collectionId: varchar("collection_id", { length: 36 }).notNull().unique(), // slug: atom01-jinsoul-101z
    eventId: uuid("event_id").references(() => events.id, {
      onDelete: "set null",
    }),
    description: varchar("description", { length: 255 }),
    contributor: citext("address", { length: 42 }).notNull(),
  },
  (t) => [
    index("collection_data_collection_id_idx").on(t.collectionId),
    index("collection_data_event_idx").on(t.eventId),
    index("collection_data_contributor_idx").on(t.contributor),
  ],
);

export const fxRates = pgTable(
  "fx_rates",
  {
    date: date("date", { mode: "string" }).notNull(),
    currency: varchar("currency", { length: 3 }).notNull(),
    rateToUsd: real("rate_to_usd").notNull(),
    updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.date, t.currency] }),
    // latest rate per currency
    index("fx_rates_currency_date_idx").on(t.currency, t.date.desc().nullsFirst()),
  ],
);

export const collectionPriceStats = pgTable("collection_price_stats", {
  collectionId: varchar("collection_id", { length: 36 }).primaryKey(),
  medianPriceUsd: real("median_price_usd").notNull(),
  listingCount: integer("listing_count").notNull(),
  minPriceUsd: real("min_price_usd").notNull(),
  maxPriceUsd: real("max_price_usd").notNull(),
  updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
});

/**
 * Daily snapshot of `collection_price_stats`, written by the same job. The last
 * run of each UTC day wins, so a collection has at most one row per day.
 */
export const collectionPriceHistory = pgTable(
  "collection_price_history",
  {
    collectionId: varchar("collection_id", { length: 36 }).notNull(),
    date: date("date", { mode: "string" }).notNull(),
    floorUsd: real("floor_usd").notNull(),
    medianUsd: real("median_usd").notNull(),
    listingCount: integer("listing_count").notNull(),
  },
  (t) => [primaryKey({ columns: [t.collectionId, t.date] })],
);

export const cosmoTokens = pgTable(
  "cosmo_tokens",
  {
    id: serial("id").primaryKey(),
    accessToken: varchar("access_token", { length: 255 }).notNull(),
    refreshToken: varchar("refresh_token", { length: 255 }).notNull(),
  },
  (t) => [
    index("cosmo_tokens_access_token_idx").on(t.accessToken),
    index("cosmo_tokens_refresh_token_idx").on(t.refreshToken),
  ],
);

export const gravities = pgTable(
  "gravities",
  {
    id: serial("id").primaryKey(),
    artist: citext("artist", { length: 36 }).notNull(),
    cosmoId: integer("cosmo_id").notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    description: varchar("description", { length: 255 }).notNull(),
    image: varchar("image", { length: 255 }).notNull(),
    gravityType: varchar("gravity_type", { length: 32 }).notNull().$type<CosmoGravityType>(),
    pollType: varchar("poll_type", { length: 32 }).notNull().$type<CosmoPollType>(),
    startDate: timestamp("start_date", { mode: "date" }).notNull(),
    endDate: timestamp("end_date", { mode: "date" }).notNull(),
  },
  (t) => [
    index("gravities_artist_idx").on(t.artist),
    index("gravities_cosmo_id_idx").on(t.cosmoId),
  ],
);

export const gravityPolls = pgTable(
  "gravity_polls",
  {
    id: serial("id").primaryKey(),
    cosmoGravityId: integer("cosmo_gravity_id").notNull(),
    cosmoId: integer("cosmo_id").notNull(),
    pollIdOnChain: integer("poll_id_on_chain").notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    startDate: timestamp("start_date", { mode: "date" }),
    endDate: timestamp("end_date", { mode: "date" }),
  },
  (t) => [
    index("gravity_polls_cosmo_gravity_id_idx").on(t.cosmoGravityId),
    index("gravity_polls_cosmo_id_idx").on(t.cosmoId),
    index("gravity_polls_poll_id_on_chain_idx").on(t.pollIdOnChain),
  ],
);

export const gravityPollCandidates = pgTable(
  "gravity_poll_candidates",
  {
    id: serial("id").primaryKey(),
    cosmoGravityPollId: integer("cosmo_gravity_poll_id").notNull(),
    candidateId: integer("candidate_id").notNull(), // just the index in the array
    cosmoId: varchar("cosmo_id", { length: 64 }).notNull(),
    title: varchar("title", { length: 255 }).notNull(),
    image: varchar("image", { length: 255 }).notNull(),
  },
  (t) => [
    index("gravity_poll_candidates_cosmo_gravity_poll_id_idx").on(t.cosmoGravityPollId),
    index("gravity_poll_candidates_candidate_id_idx").on(t.candidateId),
    index("gravity_poll_candidates_cosmo_id_idx").on(t.cosmoId),
  ],
);

// #region Moderation
export const reports = pgTable(
  "reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    createdAt,
    reporterId: text("reporter_id").references(() => user.id, {
      onDelete: "set null",
    }),
    targetType: reportTargetType("target_type").notNull(),
    targetId: text("target_id").notNull(),
    reason: varchar("reason", { length: 32 }).$type<StoredReportReason>().notNull(),
    note: varchar("note", { length: 1000 }),
    status: reportStatus("status").notNull().default("open"),
    resolvedBy: text("resolved_by").references(() => user.id, {
      onDelete: "set null",
    }),
    resolvedAt: timestamp("resolved_at", { mode: "date" }),
  },
  (t) => [
    // one open report per reporter and target; escalated reports are still open
    uniqueIndex("reports_open_reporter_target_idx")
      .on(t.reporterId, t.targetType, t.targetId)
      .where(sql`${t.status} IN ('open', 'escalated')`),
    // serves the staff queue's keyset paging
    index("reports_status_created_idx").on(t.status, t.createdAt, t.id),
    index("reports_target_idx").on(t.targetType, t.targetId),
    check(
      "reports_resolved_chk",
      sql`(${t.status} IN ('resolved', 'dismissed')) = (${t.resolvedAt} IS NOT NULL)`,
    ),
  ],
);

/**
 * Append-only log of staff reads and actions. `staff_id` has no foreign key,
 * so the rows outlive a staff member's deleted account.
 */
export const staffAudit = pgTable(
  "staff_audit",
  {
    id: serial("id").primaryKey(),
    createdAt,
    staffId: text("staff_id").notNull(),
    action: varchar("action", { length: 48 }).$type<StaffAuditAction>().notNull(),
    targetType: varchar("target_type", { length: 16 }).$type<StaffAuditTargetType>().notNull(),
    targetId: text("target_id").notNull(),
    reportId: uuid("report_id").references(() => reports.id, {
      onDelete: "set null",
    }),
    detail: jsonb("detail").$type<StaffAuditDetail>(),
  },
  (t) => [
    index("staff_audit_staff_idx").on(t.staffId, t.id),
    index("staff_audit_action_idx").on(t.action, t.id),
    index("staff_audit_report_idx").on(t.reportId),
    index("staff_audit_target_idx").on(t.targetType, t.targetId),
  ],
);
// #endregion

// #region Trades
/**
 * Inlines constant enum values into a check or index predicate, which
 * drizzle-kit can't parameterise.
 */
function sqlValues(values: readonly string[]) {
  return sql.raw(values.map((value) => `'${value}'`).join(", "));
}

const tradeTimestamp = (name: string) => timestamp(name, { mode: "date", withTimezone: true });

/**
 * Listings and the trades they turn into, plus offers, which are trades that
 * start pending. `from` is the poster or a direct offer's sender, and `to`
 * the claimer, buyer or recipient; a listing has no `to`. Both addresses
 * are pinned when the row is created or accepted, and the drain compares
 * transfers against them. Parties are set null when their account is
 * deleted, which live trades block.
 *
 * `proposed_by` is the side that proposed a trade that started as an offer
 * (a direct offer or a counter, both from `from`, or an offer on a listing,
 * from its claimer `to`), kept once the offer ends: the proposer may
 * withdraw it and the other side answers it. A listing and a claim, which
 * starts accepted, leave it null.
 *
 * A listing offers a pool of objekts in units: `unit_size` of them for its
 * want rows at their counts. Each claim takes some number of units and
 * becomes its own trade, so one listing can have several live trades. A buy
 * listing has no pool: it pays for up to `max_units` units, and each of its
 * trades records the `units` it filled.
 *
 * The collection arrays copy the indexer's values verbatim for every objekt a
 * listing offers, so the feed's filters run without crossing databases.
 */
export const tradeOffers = pgTable(
  "trade_offers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: tradeOfferKind("kind").notNull(),
    status: tradeOfferStatus("status").notNull(),
    fromUserId: varchar("from_user_id", { length: 32 }).references(() => user.id, {
      onDelete: "set null",
    }),
    toUserId: varchar("to_user_id", { length: 32 }).references(() => user.id, {
      onDelete: "set null",
    }),
    fromAddress: citext("from_address", { length: 42 }).notNull(),
    toAddress: citext("to_address", { length: 42 }),
    // the offer a counter replies to
    parentId: uuid("parent_id").references((): AnyPgColumn => tradeOffers.id, {
      onDelete: "set null",
    }),
    // judged against the drain's chain-time watermark, not the clock
    deadlineAt: tradeTimestamp("deadline_at"),
    // how a listing with a payment takes offers; null on other listings and trades
    offers: listingOfferMode("offers"),
    /**
     * Who sends a listing's payment want: `to` the claimer (a sale, or a
     * payment alongside objekts), `from` the poster (on top of their
     * objekts). Null on listings without a payment and on trades, whose
     * payment items carry their own sender.
     */
    paymentSide: tradeSide("payment_side"),
    /**
     * The methods a payment may arrive by: a listing's, and on a trade with a
     * payment the listing's as the claim read them, so an edit never changes
     * a live trade's. Empty without a payment.
     */
    paymentMethods: paymentMethod("payment_methods").array().notNull().default([]),
    // the pool objekts one unit of a listing takes; null on trades and buy listings
    unitSize: smallint("unit_size"),
    // the most units a buy listing takes, in place of a pool; null on other rows
    maxUnits: smallint("max_units"),
    // the units a trade from a buy listing filled; null on other rows
    units: smallint("units"),
    // which of its listing's options a claim or an offer on a listing gives; null on other rows
    listingOption: smallint("listing_option"),
    slugs: varchar("slugs", { length: 255 }).array().notNull().default([]),
    artists: varchar("artists", { length: 32 }).array().notNull().default([]),
    seasons: varchar("seasons", { length: 32 }).array().notNull().default([]),
    members: varchar("members", { length: 32 }).array().notNull().default([]),
    classes: varchar("classes", { length: 8 }).array().notNull().default([]),
    onOfflines: varchar("on_offlines", { length: 16 }).array().notNull().default([]),
    collectionNos: varchar("collection_nos", { length: 8 }).array().notNull().default([]),
    cancelledBy: tradeCanceller("cancelled_by"),
    /**
     * The side asking the other to agree to cancel a live trade, or null.
     * Every way a trade ends nulls it, and only a live trade's is read.
     */
    cancelRequestedBy: tradeSide("cancel_requested_by"),
    proposedBy: tradeSide("proposed_by"),
    disputeReportId: uuid("dispute_report_id").references(() => reports.id, {
      onDelete: "set null",
    }),
    note: varchar("note", { length: 500 }),
    createdAt: tradeTimestamp("created_at").notNull().defaultNow(),
    /**
     * A listing's place in the feed: when it was posted or last bumped by its
     * poster, at most once per BUMP_COOLDOWN. Millisecond precision, so the
     * feed's cursor survives a round trip through a JS Date. Meaningless on
     * trades, which keep their insert time.
     */
    bumpedAt: timestamp("bumped_at", {
      mode: "date",
      withTimezone: true,
      precision: 3,
    })
      .notNull()
      .defaultNow(),
    /**
     * Moves on every update but a bump, so accepting can refuse a listing
     * that changed after the claimer opened it. Listing writes set it from
     * the database clock, never less than a millisecond past the old value,
     * so it strictly increases; `$onUpdate` covers every other writer.
     * Millisecond precision, so the value survives a round trip through a JS
     * Date.
     */
    updatedAt: timestamp("updated_at", {
      mode: "date",
      withTimezone: true,
      precision: 3,
    })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    // a pending offer's answer window; listings don't expire
    expiresAt: tradeTimestamp("expires_at"),
    acceptedAt: tradeTimestamp("accepted_at"),
    endedAt: tradeTimestamp("ended_at"),
  },
  (t) => [
    // the feed, a backward scan for `order by bumped_at desc, id desc`
    index("trade_offers_feed_idx")
      .on(t.bumpedAt, t.id)
      .where(sql`${t.kind} = 'listing' AND ${t.status} = 'open'`),
    /**
     * Offering narrows on any subset of these offered-objekt columns before
     * the per-objekt EXISTS over the items. At 50k open listings a selective
     * Offering page reads about 1,900 buffers through it against 61,000
     * through the items alone. Looking for has no listing-level arrays and
     * walks the feed index, probing each listing's wants.
     */
    index("trade_offers_feed_filters_idx")
      .using(
        "gin",
        t.slugs,
        t.artists,
        t.seasons,
        t.members,
        t.classes,
        t.onOfflines,
        t.collectionNos,
      )
      .where(sql`${t.kind} = 'listing' AND ${t.status} = 'open'`),
    // my trades, sales pages and the deletion check
    index("trade_offers_from_user_idx").on(t.fromUserId, t.status),
    index("trade_offers_to_user_idx").on(t.toUserId, t.status),
    // trade-timers' scan for accepted trades past the watermark
    index("trade_offers_deadline_idx")
      .on(t.deadlineAt)
      .where(sql`${t.kind} = 'trade' AND ${t.status} = 'accepted'`),
    // trade-timers' scan for pending offers past their 72 hours
    index("trade_offers_expiry_idx")
      .on(t.expiresAt)
      .where(sql`${t.kind} = 'trade' AND ${t.status} = 'pending'`),
    check(
      "trade_offers_status_chk",
      sql`CASE ${t.kind} WHEN 'listing' THEN ${t.status} IN (${sqlValues(listingStatuses)}) ELSE ${t.status} IN (${sqlValues(tradeStatuses)}) END`,
    ),
    check(
      "trade_offers_listing_chk",
      sql`${t.kind} = 'trade' OR num_nulls(${t.toUserId}, ${t.toAddress}, ${t.parentId}, ${t.deadlineAt}, ${t.acceptedAt}, ${t.expiresAt}) = 6`,
    ),
    check(
      "trade_offers_listing_option_chk",
      sql`${t.listingOption} IS NULL OR (${t.kind} = 'trade' AND ${t.listingOption} >= 0)`,
    ),
    check(
      "trade_offers_unit_size_chk",
      sql`CASE ${t.kind} WHEN 'listing' THEN num_nulls(${t.unitSize}, ${t.maxUnits}) = 1 AND coalesce(${t.unitSize}, ${t.maxUnits}) > 0 ELSE num_nulls(${t.unitSize}, ${t.maxUnits}) = 2 END`,
    ),
    check(
      "trade_offers_units_chk",
      sql`${t.units} IS NULL OR (${t.kind} = 'trade' AND ${t.units} > 0)`,
    ),
    check(
      "trade_offers_trade_chk",
      sql`${t.kind} = 'listing' OR (${t.toAddress} IS NOT NULL AND ${t.offers} IS NULL AND ${t.note} IS NULL AND ${t.paymentSide} IS NULL)`,
    ),
    // a listing's payment has a side, an offer mode and at least one method, or none of them
    check(
      "trade_offers_payment_chk",
      sql`${t.kind} = 'trade' OR num_nulls(${t.paymentSide}, ${t.offers}, nullif(cardinality(${t.paymentMethods}), 0)) IN (0, 3)`,
    ),
    check(
      "trade_offers_accepted_chk",
      sql`${t.kind} = 'listing' OR ${t.status} NOT IN ('accepted', 'disputed', 'completed', 'timed_out') OR (${t.deadlineAt} IS NOT NULL AND ${t.acceptedAt} IS NOT NULL)`,
    ),
    check("trade_offers_pending_chk", sql`${t.status} <> 'pending' OR ${t.expiresAt} IS NOT NULL`),
    check(
      "trade_offers_proposed_chk",
      sql`(${t.status} <> 'pending' OR ${t.proposedBy} IS NOT NULL) AND (${t.kind} = 'trade' OR ${t.proposedBy} IS NULL)`,
    ),
    check(
      "trade_offers_ended_chk",
      sql`(${t.status} IN (${sqlValues(endedStatuses)})) = (${t.endedAt} IS NOT NULL)`,
    ),
    check(
      "trade_offers_cancelled_chk",
      sql`(${t.status} = 'cancelled') = (${t.cancelledBy} IS NOT NULL)`,
    ),
    check(
      "trade_offers_disputed_chk",
      sql`${t.status} <> 'disputed' OR ${t.disputeReportId} IS NOT NULL`,
    ),
  ],
);

/**
 * Everything a listing or trade moves: tokens and payments, each sent by
 * one side. A listing's own tokens are its pool; a claim copies the ones it
 * picked into its trade, keeping `listing_id`, and the trade's copies stay
 * as they are when the listing is edited. `live` is set in the same
 * statement as every status change and is only ever true on an accepted or
 * disputed trade's tokens, so a token can be in one such trade at a time,
 * and a pool token with a live copy can't be picked by another claim.
 * Tokens copy their collection's indexer values verbatim, like the listing
 * arrays. A pool token given in a completed trade, or gone from the poster,
 * is marked with `left_at` rather than deleted, so the listing keeps what it
 * offered; an edit replaces only the tokens still in the pool. An edit, or
 * the drain dropping a token that left the poster, updates the listing row
 * in the same transaction. Claims and completions don't, since the tokens
 * they touch were already out of the free pool.
 */
export const tradeOfferItems = pgTable(
  "trade_offer_items",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    offerId: uuid("offer_id")
      .notNull()
      .references(() => tradeOffers.id, { onDelete: "cascade" }),
    // the listing a trade's token came from
    listingId: uuid("listing_id").references(() => tradeOffers.id, {
      onDelete: "set null",
    }),
    sender: tradeSide("sender").notNull(),
    kind: tradeItemKind("kind").notNull(),
    // integer like pins and binder entries; the indexer's is text
    tokenId: integer("token_id"),
    slug: varchar("slug", { length: 255 }),
    artist: varchar("artist", { length: 32 }),
    member: varchar("member", { length: 32 }),
    // every member the collection names, which the member filters match on
    members: varchar("members", { length: 32 }).array(),
    season: varchar("season", { length: 32 }),
    class: varchar("class", { length: 8 }),
    onOffline: varchar("on_offline", { length: 16 }),
    collectionNo: varchar("collection_no", { length: 8 }),
    amount: numeric("amount", { precision: 14, scale: 2 }),
    currency: varchar("currency", { length: 3 }),
    method: paymentMethod("method"),
    live: boolean("live").notNull().default(false),
    // chain time and hash of the transfer the drain matched
    transferredAt: tradeTimestamp("transferred_at"),
    txHash: varchar("tx_hash", { length: 66 }),
    /**
     * Another copy of the item's collection that its receiver accepted in
     * place of `token_id`, and the address it came from. `transferred_at` and
     * `tx_hash` are then that copy's transfer, while `token_id` stays the
     * pinned token for the pool and the `live` reservation.
     */
    substituteTokenId: integer("substitute_token_id"),
    substituteFrom: citext("substitute_from", { length: 42 }),
    // when a payment's sender marked it paid, a record that settles nothing
    markedPaidAt: tradeTimestamp("marked_paid_at"),
    // when a payment's recipient said it arrived, and `method` how
    confirmedAt: tradeTimestamp("confirmed_at"),
    /**
     * When a pool token left its listing's pool: given in one of the
     * listing's completed trades, or gone from the poster. The row stays as
     * the listing's history, and every read of the pool skips it.
     */
    leftAt: tradeTimestamp("left_at"),
    /**
     * The want row a claimer's token fills, on a trade from a listing that closes once it has what
     * it asks for (`needed` on the row). Null on every other item, and once an edit replaces the
     * row. What a row still needs is read from the trades that hold these.
     */
    wantId: bigint("want_id", { mode: "number" }).references(
      (): AnyPgColumn => tradeListingWants.id,
      { onDelete: "set null" },
    ),
  },
  (t) => [
    // one live trade per token, which also reserves a listing's picked tokens
    uniqueIndex("trade_offer_items_live_token_idx")
      .on(t.tokenId)
      .where(sql`${t.live}`),
    // the drain's lookup of every offer a transferred token is part of
    index("trade_offer_items_token_idx").on(t.tokenId),
    index("trade_offer_items_offer_idx").on(t.offerId),
    index("trade_offer_items_listing_idx").on(t.listingId),
    // what each want row was given, and the rows an edit's delete sets null
    index("trade_offer_items_want_idx")
      .on(t.wantId)
      .where(sql`${t.wantId} IS NOT NULL`),
    // one transfer settles at most one item as an accepted copy
    uniqueIndex("trade_offer_items_substitute_idx")
      .on(t.substituteTokenId, t.txHash)
      .where(sql`${t.substituteTokenId} IS NOT NULL`),
    check(
      "trade_offer_items_objekt_chk",
      sql`CASE ${t.kind} WHEN 'objekt' THEN num_nulls(${t.tokenId}, ${t.slug}, ${t.artist}, ${t.member}, ${t.members}, ${t.season}, ${t.class}, ${t.onOffline}, ${t.collectionNo}) = 0 AND cardinality(${t.members}) > 0 AND num_nonnulls(${t.amount}, ${t.currency}, ${t.method}, ${t.markedPaidAt}, ${t.confirmedAt}) = 0 ELSE num_nonnulls(${t.tokenId}, ${t.slug}, ${t.artist}, ${t.member}, ${t.members}, ${t.season}, ${t.class}, ${t.onOffline}, ${t.collectionNo}, ${t.transferredAt}, ${t.txHash}) = 0 AND coalesce(${t.amount}, 0) > 0 AND ${t.currency} IS NOT NULL AND NOT ${t.live} END`,
    ),
    check(
      "trade_offer_items_transfer_chk",
      sql`(${t.transferredAt} IS NULL) = (${t.txHash} IS NULL)`,
    ),
    check(
      "trade_offer_items_substitute_chk",
      sql`(${t.substituteTokenId} IS NULL) = (${t.substituteFrom} IS NULL) AND (${t.substituteTokenId} IS NULL OR (${t.kind} = 'objekt' AND ${t.transferredAt} IS NOT NULL))`,
    ),
    // only a listing's own pool rows leave, which have no listing_id and are never live
    check(
      "trade_offer_items_left_chk",
      sql`${t.leftAt} IS NULL OR (${t.listingId} IS NULL AND NOT ${t.live})`,
    ),
    check(
      "trade_offer_items_want_chk",
      sql`${t.wantId} IS NULL OR (${t.kind} = 'objekt' AND ${t.sender} = 'to')`,
    ),
  ],
);

/**
 * What one unit of a listing asks for. Exact rows name a collection and copy
 * its indexer values, range rows hold their ranges in
 * `trade_listing_want_ranges`, choice rows name their collections in
 * `trade_listing_want_options`, and a payment row prices the listing's
 * payment, with no amount when the listing only takes offers on it. Rows
 * sharing an `option` are one option, all of its rows required, with each
 * count multiplied by the units a claim takes; the claimer gives one
 * option. The claimer's payment rows sit in the options that ask for one,
 * and the poster's payment on top is one row in option 0 that prices every
 * option. A listing's wants are inserted together and replaced together on
 * edit, so id order is the posted order. Any change to them updates the
 * listing row in the same transaction.
 *
 * `needed` is how many objekts a row takes across all of the listing's
 * trades, a whole number of its `count`, on a listing that closes once it
 * has them all. A choice row that has it takes each of its collections
 * once. Null takes them for as long as the pool lasts.
 */
export const tradeListingWants = pgTable(
  "trade_listing_wants",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => tradeOffers.id, { onDelete: "cascade" }),
    kind: tradeWantKind("kind").notNull(),
    // the option the row belongs to, 0 for a listing with one
    option: smallint("option").notNull().default(0),
    count: smallint("count"),
    // the only version an exact or range row takes, null for either
    version: objektVersion("version"),
    // the objekts the row takes in all, null while it takes them without end
    needed: smallint("needed"),
    slug: varchar("slug", { length: 255 }),
    artist: varchar("artist", { length: 32 }),
    member: varchar("member", { length: 32 }),
    // every member an exact row's collection names, which the member filters match on
    members: varchar("members", { length: 32 }).array(),
    season: varchar("season", { length: 32 }),
    class: varchar("class", { length: 8 }),
    onOffline: varchar("on_offline", { length: 16 }),
    collectionNo: varchar("collection_no", { length: 8 }),
    amount: numeric("amount", { precision: 14, scale: 2 }),
    currency: varchar("currency", { length: 3 }),
  },
  (t) => [
    // a listing's wants in the order they were posted, which is id order
    index("trade_listing_wants_listing_idx").on(t.listingId, t.id),
    // at most one payment per option
    uniqueIndex("trade_listing_wants_payment_idx")
      .on(t.listingId, t.option)
      .where(sql`${t.kind} = 'payment'`),
    check("trade_listing_wants_option_chk", sql`${t.option} >= 0`),
    check(
      "trade_listing_wants_needed_chk",
      sql`${t.needed} IS NULL OR (${t.kind} <> 'payment' AND ${t.needed} > 0 AND ${t.needed} % ${t.count} = 0)`,
    ),
    check(
      "trade_listing_wants_shape_chk",
      sql`CASE ${t.kind}
        WHEN 'exact' THEN coalesce(${t.count}, 0) > 0 AND num_nulls(${t.slug}, ${t.artist}, ${t.member}, ${t.members}, ${t.season}, ${t.class}, ${t.onOffline}, ${t.collectionNo}) = 0 AND cardinality(${t.members}) > 0 AND num_nonnulls(${t.amount}, ${t.currency}) = 0
        WHEN 'range' THEN coalesce(${t.count}, 0) > 0 AND num_nonnulls(${t.slug}, ${t.artist}, ${t.member}, ${t.members}, ${t.season}, ${t.class}, ${t.onOffline}, ${t.collectionNo}, ${t.amount}, ${t.currency}) = 0
        WHEN 'choice' THEN coalesce(${t.count}, 0) > 0 AND num_nonnulls(${t.version}, ${t.slug}, ${t.artist}, ${t.member}, ${t.members}, ${t.season}, ${t.class}, ${t.onOffline}, ${t.collectionNo}, ${t.amount}, ${t.currency}) = 0
        ELSE coalesce(${t.amount}, 1) > 0 AND ${t.currency} IS NOT NULL AND num_nonnulls(${t.count}, ${t.version}, ${t.slug}, ${t.artist}, ${t.member}, ${t.members}, ${t.season}, ${t.class}, ${t.onOffline}, ${t.collectionNo}) = 0
      END`,
    ),
  ],
);

/**
 * The ranges of a range row, in the order the poster added them. An objekt
 * fits the row when some range matches it, and a range matches when every
 * column holds the objekt's value, where an empty array matches any value.
 * At least one range per row and one narrowed column per range is enforced
 * by the input schemas, since a CHECK can't span tables. They're inserted
 * and replaced with their row.
 */
export const tradeListingWantRanges = pgTable(
  "trade_listing_want_ranges",
  {
    wantId: bigint("want_id", { mode: "number" })
      .notNull()
      .references(() => tradeListingWants.id, { onDelete: "cascade" }),
    position: smallint("position").notNull(),
    artists: varchar("artists", { length: 32 }).array().notNull().default([]),
    members: varchar("members", { length: 32 }).array().notNull().default([]),
    seasons: varchar("seasons", { length: 32 }).array().notNull().default([]),
    classes: varchar("classes", { length: 8 }).array().notNull().default([]),
    onOfflines: varchar("on_offlines", { length: 16 }).array().notNull().default([]),
    collectionNos: varchar("collection_nos", { length: 8 }).array().notNull().default([]),
  },
  (t) => [primaryKey({ columns: [t.wantId, t.position] })],
);

/**
 * The collections a choice row accepts, any mix of them up to its count.
 * Each copies the collection's indexer values like an exact row, so the
 * feed's Looking for filter runs without crossing databases. They're
 * inserted and replaced with their row.
 */
export const tradeListingWantOptions = pgTable(
  "trade_listing_want_options",
  {
    wantId: bigint("want_id", { mode: "number" })
      .notNull()
      .references(() => tradeListingWants.id, { onDelete: "cascade" }),
    slug: varchar("slug", { length: 255 }).notNull(),
    artist: varchar("artist", { length: 32 }).notNull(),
    member: varchar("member", { length: 32 }).notNull(),
    // every member the collection names, which the member filters match on
    members: varchar("members", { length: 32 }).array().notNull(),
    season: varchar("season", { length: 32 }).notNull(),
    class: varchar("class", { length: 8 }).notNull(),
    onOffline: varchar("on_offline", { length: 16 }).notNull(),
    collectionNo: varchar("collection_no", { length: 8 }).notNull(),
    // the only version the row takes of this collection, null for either
    version: objektVersion("version"),
  },
  (t) => [primaryKey({ columns: [t.wantId, t.slug] })],
);

/**
 * A trade's chat and timeline in one stream. Text messages have a sender, or
 * none once their account is deleted. `by_staff` marks a text message staff
 * wrote to both parties, and outlives the staff member's account. A text
 * body is ciphertext only apps/chat reads and writes, blanked when staff
 * remove the message (`removed_at`) and 14 days after the trade ends. Events are
 * system or staff actions with a typed payload.
 */
export const tradeMessages = pgTable(
  "trade_messages",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    tradeId: uuid("trade_id")
      .notNull()
      .references(() => tradeOffers.id, { onDelete: "cascade" }),
    senderId: varchar("sender_id", { length: 32 }).references(() => user.id, {
      onDelete: "set null",
    }),
    byStaff: boolean("by_staff").notNull().default(false),
    kind: tradeMessageKind("kind").notNull(),
    body: bytea("body"),
    event: jsonb("event").$type<TradeEvent>(),
    removedAt: tradeTimestamp("removed_at"),
    createdAt: tradeTimestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("trade_messages_trade_idx").on(t.tradeId, t.id),
    // the messages chat-retention still has to blank, which leave it once blanked
    index("trade_messages_body_idx")
      .on(t.tradeId)
      .where(sql`${t.kind} = 'text' AND ${t.body} IS NOT NULL`),
    check(
      "trade_messages_kind_chk",
      sql`CASE ${t.kind} WHEN 'text' THEN ${t.event} IS NULL ELSE ${t.event} IS NOT NULL AND num_nonnulls(${t.body}, ${t.senderId}, ${t.removedAt}) = 0 END`,
    ),
    check("trade_messages_removed_chk", sql`${t.removedAt} IS NULL OR ${t.body} IS NULL`),
    check("trade_messages_staff_chk", sql`NOT ${t.byStaff} OR ${t.kind} = 'text'`),
  ],
);

/**
 * A reported chat message's own encrypted copy, so the evidence outlives the
 * message's removal and retention. No foreign key to the message, trade or
 * sender for the same reason.
 */
export const reportMessages = pgTable(
  "report_messages",
  {
    reportId: uuid("report_id")
      .primaryKey()
      .references(() => reports.id, { onDelete: "cascade" }),
    messageId: bigint("message_id", { mode: "number" }).notNull(),
    tradeId: uuid("trade_id").notNull(),
    senderId: varchar("sender_id", { length: 32 }),
    sentAt: tradeTimestamp("sent_at").notNull(),
    body: bytea("body").notNull(),
  },
  (t) => [index("report_messages_trade_idx").on(t.tradeId)],
);

/**
 * One rating per party per trade, showing from the moment it's left.
 * `scored` says whether it counts towards the rated address's stats, set
 * when it's left (`feedbackScored()`). The addresses are the trade's pinned
 * ones, so received feedback follows the rated COSMO address across
 * account deletion and link transfers, while the user columns are set null
 * when an account is deleted. Moderators remove a rating by stamping it;
 * nothing is ever edited.
 */
export const tradeFeedback = pgTable(
  "trade_feedback",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tradeId: uuid("trade_id")
      .notNull()
      .references(() => tradeOffers.id, { onDelete: "cascade" }),
    fromUserId: varchar("from_user_id", { length: 32 }).references(() => user.id, {
      onDelete: "set null",
    }),
    toUserId: varchar("to_user_id", { length: 32 }).references(() => user.id, {
      onDelete: "set null",
    }),
    fromAddress: citext("from_address", { length: 42 }).notNull(),
    toAddress: citext("to_address", { length: 42 }).notNull(),
    raterSide: tradeSide("rater_side").notNull(),
    // the rater's role; the profile's role filter reads the rated party's inverse
    role: feedbackRole("role").notNull(),
    rating: feedbackRating("rating").notNull(),
    // null when the rater left no comment
    comment: varchar("comment", { length: 280 }),
    scored: boolean("scored").notNull(),
    createdAt: tradeTimestamp("created_at").notNull().defaultNow(),
    removedAt: tradeTimestamp("removed_at"),
  },
  (t) => [
    uniqueIndex("trade_feedback_trade_side_idx").on(t.tradeId, t.raterSide),
    // the profile's keyset over an address's received feedback
    index("trade_feedback_to_address_idx").on(
      t.toAddress,
      t.createdAt.desc().nullsFirst(),
      t.id.desc().nullsFirst(),
    ),
    // serve the set-null cascades when an account is deleted
    index("trade_feedback_to_user_idx").on(t.toUserId),
    index("trade_feedback_from_user_idx").on(t.fromUserId),
    check("trade_feedback_addresses_chk", sql`${t.fromAddress} <> ${t.toAddress}`),
    // both users are null once both accounts are deleted
    check(
      "trade_feedback_users_chk",
      sql`${t.fromUserId} IS NULL OR ${t.toUserId} IS NULL OR ${t.fromUserId} <> ${t.toUserId}`,
    ),
  ],
);

/**
 * Received feedback per COSMO address: the lifetime counts of its scored
 * ratings no moderator removed, kept by an upsert in the transaction that
 * leaves or removes one (`addFeedbackStats()`). Keyed by address with no
 * foreign key, so it belongs to whichever user links the address now and
 * survives account deletion. `score` is positives minus negatives, and
 * `percent_positive` the share of positives among positives and negatives,
 * null with neither.
 */
export const userFeedbackStats = pgTable(
  "user_feedback_stats",
  {
    address: citext("address", { length: 42 }).primaryKey(),
    positive: integer("positive").notNull().default(0),
    neutral: integer("neutral").notNull().default(0),
    negative: integer("negative").notNull().default(0),
    score: integer("score")
      .notNull()
      .generatedAlwaysAs(sql`positive - negative`),
    percentPositive: doublePrecision("percent_positive").generatedAlwaysAs(
      sql`positive::float8 / nullif(positive + negative, 0)`,
    ),
  },
  (t) => [
    check("user_feedback_stats_positive_chk", sql`${t.positive} >= 0`),
    check("user_feedback_stats_neutral_chk", sql`${t.neutral} >= 0`),
    check("user_feedback_stats_negative_chk", sql`${t.negative} >= 0`),
  ],
);
// #endregion

// #region Legacy
export const lists = pgTable(
  "lists",
  {
    id: serial("id").primaryKey(),
    userAddress: citext("user_address", { length: 42 }).notNull(),
    name: varchar("name", { length: 24 }).notNull(),
    slug: citext("slug", { length: 24 }).notNull(),
  },
  (t) => [index("lists_address_idx").on(t.userAddress), index("lists_slug_idx").on(t.slug)],
);

export const listEntries = pgTable(
  "list_entries",
  {
    id: serial("id").primaryKey(),
    listId: integer("list_id")
      .notNull()
      .references(() => lists.id, {
        onDelete: "cascade",
      }),
    collectionId: varchar("collection_id", { length: 36 }).notNull(), // slug: atom01-jinsoul-101z
  },
  (t) => [index("list_entries_list_idx").on(t.listId)],
);
// #endregion

/**
 * SQL for cosmo username tracking trigger
 * 
-- create trigger function to track username changes
CREATE OR REPLACE FUNCTION track_cosmo_id_changes()
RETURNS TRIGGER AS $$
BEGIN
    -- check if username actually changed
    IF OLD.username IS DISTINCT FROM NEW.username THEN
        -- insert the address and new username into cosmo_account_changes
        INSERT INTO cosmo_account_changes (address, username)
        VALUES (NEW.address, NEW.username);
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- create trigger on cosmo_account table
CREATE TRIGGER cosmo_account_username_change_trigger
AFTER UPDATE OF username ON cosmo_account
FOR EACH ROW
EXECUTE FUNCTION track_cosmo_id_changes();

 */
