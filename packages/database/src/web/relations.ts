import { defineRelations } from "drizzle-orm";
import * as schema from "./schema";

export const relations = defineRelations(schema, (r) => ({
  cosmoAccounts: {
    lockedObjekts: r.many.lockedObjekts(),
    pins: r.many.pins(),
    user: r.one.user({
      from: r.cosmoAccounts.userId,
      to: r.user.id,
    }),
    objektLists: r.many.objektLists({
      from: r.cosmoAccounts.userId,
      to: r.objektLists.userId,
    }),
    binders: r.many.binders({
      from: r.cosmoAccounts.userId,
      to: r.binders.userId,
    }),
    polygonVotes: r.many.polygonVotes({
      from: r.cosmoAccounts.polygonAddress,
      to: r.polygonVotes.address,
    }),
    idChanges: r.many.cosmoAccountChanges({
      from: r.cosmoAccounts.address,
      to: r.cosmoAccountChanges.address,
    }),
  },
  cosmoLinkAudit: {
    cosmoAccount: r.one.cosmoAccounts({
      from: r.cosmoLinkAudit.cosmoAccountId,
      to: r.cosmoAccounts.id,
      optional: false,
    }),
    user: r.one.user({
      from: r.cosmoLinkAudit.userId,
      to: r.user.id,
    }),
  },
  lockedObjekts: {
    profile: r.one.cosmoAccounts({
      from: r.lockedObjekts.address,
      to: r.cosmoAccounts.address,
    }),
  },
  pins: {
    profile: r.one.cosmoAccounts({
      from: r.pins.address,
      to: r.cosmoAccounts.address,
    }),
    binder: r.one.binders({
      from: r.pins.binderId,
      to: r.binders.id,
    }),
  },
  collectionData: {
    event: r.one.events({
      from: r.collectionData.eventId,
      to: r.events.id,
    }),
    priceStats: r.one.collectionPriceStats({
      from: r.collectionData.collectionId,
      to: r.collectionPriceStats.collectionId,
    }),
  },
  objektLists: {
    entries: r.many.objektListEntries(),
    user: r.one.user({
      from: r.objektLists.userId,
      to: r.user.id,
      optional: false,
    }),
    // the owner's primary link
    cosmoAccount: r.one.cosmoAccounts({
      from: r.objektLists.userId,
      to: r.cosmoAccounts.userId,
      where: { isPrimary: true },
    }),
    linkedWantList: r.one.objektLists({
      from: r.objektLists.linkedWantListId,
      to: r.objektLists.id,
      alias: "have_want_pair",
    }),
    linkingHaveList: r.one.objektLists({
      from: r.objektLists.id,
      to: r.objektLists.linkedWantListId,
      alias: "have_want_pair",
    }),
  },
  objektListEntries: {
    objektList: r.one.objektLists({
      from: r.objektListEntries.objektListId,
      to: r.objektLists.id,
    }),
  },
  binders: {
    user: r.one.user({
      from: r.binders.userId,
      to: r.user.id,
      optional: false,
    }),
    entries: r.many.binderEntries(),
    pins: r.many.pins(),
  },
  binderEntries: {
    binder: r.one.binders({
      from: r.binderEntries.binderId,
      to: r.binders.id,
      optional: false,
    }),
  },
  notifications: {
    user: r.one.user({
      from: r.notifications.userId,
      to: r.user.id,
      optional: false,
    }),
  },
  listDrainCursor: {},
  collectionPriceStats: {},
  collectionPriceHistory: {},
  fxRates: {},
  cosmoTokens: {},
  gravities: {
    polls: r.many.gravityPolls(),
  },
  gravityPolls: {
    gravity: r.one.gravities({
      from: r.gravityPolls.cosmoGravityId,
      to: r.gravities.cosmoId,
      // a gravity will always exist for a poll
      optional: false,
    }),
    candidates: r.many.gravityPollCandidates(),
  },
  gravityPollCandidates: {
    poll: r.one.gravityPolls({
      from: r.gravityPollCandidates.cosmoGravityPollId,
      to: r.gravityPolls.cosmoId,
    }),
  },
  polygonVotes: {
    cosmoAccount: r.one.cosmoAccounts({
      from: r.polygonVotes.address,
      to: r.cosmoAccounts.polygonAddress,
    }),
  },
  user: {
    sessions: r.many.session(),
    accounts: r.many.account(),
    apiKeys: r.many.apikey(),
    // the primary link, which names the user across Apollo
    cosmoAccount: r.one.cosmoAccounts({
      from: r.user.id,
      to: r.cosmoAccounts.userId,
      where: { isPrimary: true },
    }),
    // every link, for questions like "does the user hold this address"
    cosmoAccounts: r.many.cosmoAccounts({
      from: r.user.id,
      to: r.cosmoAccounts.userId,
    }),
    objektLists: r.many.objektLists(),
    binders: r.many.binders(),
    fxRates: r.many.fxRates({
      from: r.user.currency,
      to: r.fxRates.currency,
    }),
  },
  apikey: {
    user: r.one.user({
      from: r.apikey.referenceId,
      to: r.user.id,
      optional: false,
    }),
  },
  session: {
    user: r.one.user({
      from: r.session.userId,
      to: r.user.id,
    }),
  },
  account: {
    user: r.one.user({
      from: r.account.userId,
      to: r.user.id,
    }),
  },
  // #region Events/Drops System
  eras: {
    events: r.many.events(),
  },
  events: {
    era: r.one.eras({
      from: r.events.eraId,
      to: r.eras.id,
      optional: false,
    }),
    collections: r.many.collectionData(),
  },
  // #endregion

  // #region Moderation
  reports: {
    reporter: r.one.user({
      from: r.reports.reporterId,
      to: r.user.id,
    }),
    resolver: r.one.user({
      from: r.reports.resolvedBy,
      to: r.user.id,
    }),
    // a chat message report's copy of the message
    messageCopy: r.one.reportMessages({
      from: r.reports.id,
      to: r.reportMessages.reportId,
    }),
  },
  staffAudit: {
    staff: r.one.user({
      from: r.staffAudit.staffId,
      to: r.user.id,
    }),
    report: r.one.reports({
      from: r.staffAudit.reportId,
      to: r.reports.id,
    }),
  },
  // #endregion

  // #region Trades
  tradeOffers: {
    items: r.many.tradeOfferItems({
      from: r.tradeOffers.id,
      to: r.tradeOfferItems.offerId,
    }),
    wants: r.many.tradeListingWants(),
    messages: r.many.tradeMessages(),
    feedback: r.many.tradeFeedback(),
    fromUser: r.one.user({
      from: r.tradeOffers.fromUserId,
      to: r.user.id,
    }),
    toUser: r.one.user({
      from: r.tradeOffers.toUserId,
      to: r.user.id,
    }),
    // the COSMO accounts behind the pinned addresses
    fromCosmo: r.one.cosmoAccounts({
      from: r.tradeOffers.fromAddress,
      to: r.cosmoAccounts.address,
    }),
    toCosmo: r.one.cosmoAccounts({
      from: r.tradeOffers.toAddress,
      to: r.cosmoAccounts.address,
    }),
    // received feedback of the pinned addresses
    fromStats: r.one.userFeedbackStats({
      from: r.tradeOffers.fromAddress,
      to: r.userFeedbackStats.address,
    }),
    toStats: r.one.userFeedbackStats({
      from: r.tradeOffers.toAddress,
      to: r.userFeedbackStats.address,
    }),
    // the report a dispute or a party's ban froze the trade under
    disputeReport: r.one.reports({
      from: r.tradeOffers.disputeReportId,
      to: r.reports.id,
    }),
  },
  tradeOfferItems: {
    offer: r.one.tradeOffers({
      from: r.tradeOfferItems.offerId,
      to: r.tradeOffers.id,
      optional: false,
    }),
  },
  tradeListingWants: {
    listing: r.one.tradeOffers({
      from: r.tradeListingWants.listingId,
      to: r.tradeOffers.id,
      optional: false,
    }),
    options: r.many.tradeListingWantOptions(),
    ranges: r.many.tradeListingWantRanges(),
  },
  tradeListingWantOptions: {
    want: r.one.tradeListingWants({
      from: r.tradeListingWantOptions.wantId,
      to: r.tradeListingWants.id,
      optional: false,
    }),
  },
  tradeListingWantRanges: {
    want: r.one.tradeListingWants({
      from: r.tradeListingWantRanges.wantId,
      to: r.tradeListingWants.id,
      optional: false,
    }),
  },
  tradeMessages: {
    trade: r.one.tradeOffers({
      from: r.tradeMessages.tradeId,
      to: r.tradeOffers.id,
      optional: false,
    }),
  },
  tradeFeedback: {
    trade: r.one.tradeOffers({
      from: r.tradeFeedback.tradeId,
      to: r.tradeOffers.id,
      optional: false,
    }),
    fromUser: r.one.user({
      from: r.tradeFeedback.fromUserId,
      to: r.user.id,
    }),
    toUser: r.one.user({
      from: r.tradeFeedback.toUserId,
      to: r.user.id,
    }),
    // the COSMO account and received feedback of the rater's pinned address
    fromCosmo: r.one.cosmoAccounts({
      from: r.tradeFeedback.fromAddress,
      to: r.cosmoAccounts.address,
    }),
    fromStats: r.one.userFeedbackStats({
      from: r.tradeFeedback.fromAddress,
      to: r.userFeedbackStats.address,
    }),
  },
  // #endregion

  // #region Legacy
  lists: {
    entries: r.many.listEntries(),
    profile: r.one.cosmoAccounts({
      from: r.lists.userAddress,
      to: r.cosmoAccounts.address,
    }),
  },
  listEntries: {
    list: r.one.lists({
      from: r.listEntries.listId,
      to: r.lists.id,
    }),
  },
  // #endregion
}));
