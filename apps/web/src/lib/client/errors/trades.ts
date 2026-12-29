import { m } from "@/i18n/messages";
import { objektName } from "@/lib/client/trade-listings";
import { env } from "@/lib/env/client";
import { ExpectedError } from "@/lib/universal/errors/expected";
import {
  type ClaimTokenRefusal,
  claimTokenRefusalSchema,
  isTradeErrorCode,
  listingPickRefusalSchema,
  type OfferPartnerTokenRefusal,
  offerPartnerTokenRefusalSchema,
} from "@/lib/universal/errors/trades";
import {
  type ListingFeedItem,
  type OfferRefusal,
  refusedOfferToken,
  type TokenRefusalReason,
} from "@/lib/universal/trade-listings";
import { BUMP_COOLDOWN, BUMP_WINDOW, MAX_BUMPS, REMINDER_GAP_HOURS } from "@apollo/trades/timers";
import { padSerial } from "@apollo/util";

/**
 * Maps a trade error code to a localized message, or null when the code is
 * not a known trade error code.
 */
export function formatTradeError(code: string): string | null {
  if (!isTradeErrorCode(code)) {
    return null;
  }

  switch (code) {
    case "listing_not_found":
      return m.trade_error_listing_not_found();
    case "listing_own":
      return m.trade_error_listing_own();
    case "listing_closed":
      return m.trade_error_listing_closed();
    case "listing_updated":
      return m.trade_error_listing_updated();
    case "listing_pick_unavailable":
      return m.trade_error_listing_pick_unavailable();
    case "listing_claim_exists":
      return m.trade_error_listing_claim_exists();
    case "listing_unavailable":
      return m.trade_error_listing_unavailable();
    case "listing_want_unknown":
      return m.trade_error_listing_want_unknown();
    case "listing_range_empty":
      return m.trade_error_listing_range_empty();
    case "listing_want_not_reprinted":
      return m.trade_error_listing_want_not_reprinted();
    case "listing_bump_too_soon":
      return m.trade_error_listing_bump_too_soon({ hours: BUMP_COOLDOWN / 3_600_000 });
    case "listing_bump_limit":
      return m.trade_error_listing_bump_limit({
        max: MAX_BUMPS,
        hours: BUMP_WINDOW / 3_600_000,
      });
    case "listing_full":
      return m.trade_error_listing_full();
    case "listing_units_taken":
      return m.trade_error_listing_units_taken();
    case "listing_kind_fixed":
      return m.trade_error_listing_kind_fixed();
    case "claim_assignment_invalid":
      return m.trade_error_claim_assignment_invalid();
    case "claim_token_unavailable":
      return m.trade_error_claim_token_unavailable();
    case "trade_not_found":
      return m.trade_error_trade_not_found();
    case "trade_status_changed":
      return m.trade_error_trade_status_changed();
    case "trade_cancel_started":
      return m.trade_error_trade_cancel_started();
    case "trade_cancel_started_payment":
      return m.trade_error_trade_cancel_started_payment();
    case "trade_cancel_payment_due":
      return m.trade_error_trade_cancel_payment_due();
    case "trade_transfer_pending":
      return m.trade_error_trade_transfer_pending();
    case "trade_deadline_passed":
      return m.trade_error_trade_deadline_passed();
    case "trade_own":
      return m.trade_error_trade_own();
    case "trade_party_banned":
      return m.trade_error_trade_party_banned();
    case "trade_reminder_recent":
      return m.trade_error_trade_reminder_recent({ hours: REMINDER_GAP_HOURS });
    case "trade_reminder_unreachable":
      return m.trade_error_trade_reminder_unreachable();
    case "payment_method_unaccepted":
      return m.trade_error_payment_method_unaccepted();
    case "substitute_unavailable":
      return m.trade_error_substitute_unavailable();
    case "offer_own":
      return m.trade_error_offer_own();
    case "offer_unavailable":
      return m.trade_error_offer_unavailable();
    case "offer_expired":
      return m.trade_error_offer_expired();
    case "counter_unchanged":
      return m.trade_error_counter_unchanged();
    default:
      code satisfies never;
      return null;
  }
}

/**
 * Why an offered token was refused, naming the objekt (e.g. "HaSeul 310Z")
 * and its serial.
 */
export function formatTokenRefusal(
  reason: TokenRefusalReason,
  token: { objekt: string; serial: number },
) {
  const inputs = tokenInputs(token);

  switch (reason) {
    case "not_owned":
      return m.trade_token_refusal_not_owned(inputs);
    case "untransferable":
      return m.trade_token_refusal_untransferable(inputs);
    case "locked":
      return m.trade_token_refusal_locked({
        ...inputs,
        appName: env.VITE_APP_NAME,
      });
    case "live":
      return m.trade_token_refusal_live(inputs);
  }
}

/**
 * A token on the other party's side of an offer that can't go ahead,
 * without saying why.
 */
export function formatPartnerTokenRefusal(token: { objekt: string; serial: number }) {
  return m.trade_token_refusal_partner(tokenInputs(token));
}

function tokenInputs(token: { objekt: string; serial: number }) {
  return {
    objekt: token.objekt,
    serial: padSerial(token.serial),
  };
}

/**
 * The picked token a refused offer names: the caller's own with why, or one
 * on the other party's side without.
 */
export type OfferTokenRefusal =
  ({ side: "own" } & ClaimTokenRefusal) | ({ side: "partner" } & OfferPartnerTokenRefusal);

/**
 * Reads the token a refused offer, counter or accept names, or null when it
 * names none.
 */
export function offerTokenRefusal(error: Error): OfferTokenRefusal | null {
  if (!(error instanceof ExpectedError)) return null;
  switch (error.message) {
    case "claim_token_unavailable": {
      const parsed = claimTokenRefusalSchema.safeParse(error.data);
      return parsed.success ? { side: "own", ...parsed.data } : null;
    }
    case "offer_unavailable": {
      const parsed = offerPartnerTokenRefusalSchema.safeParse(error.data);
      return parsed.success ? { side: "partner", ...parsed.data } : null;
    }
    default:
      return null;
  }
}

/**
 * A refused claim or offer the confirm dialog answers in place: the listing
 * changed since the viewer read it, another trade took one of the pool
 * objekts they picked, or one of their own tokens can't be given (each
 * named when the server could tell which).
 */
export type ClaimFailure =
  | { kind: "updated" }
  | { kind: "pick"; tokenId: number | null }
  | { kind: "token"; refusal: ClaimTokenRefusal | null };

/**
 * Reads a failed claim into what the confirm dialog shows, or null for an
 * error it leaves to a toast.
 */
export function claimFailure(error: Error): ClaimFailure | null {
  switch (error.message) {
    case "listing_updated":
      return { kind: "updated" };
    case "listing_pick_unavailable": {
      const parsed =
        error instanceof ExpectedError ? listingPickRefusalSchema.safeParse(error.data) : null;
      return {
        kind: "pick",
        tokenId: parsed?.success ? parsed.data.tokenId : null,
      };
    }
    case "claim_token_unavailable": {
      const parsed =
        error instanceof ExpectedError ? claimTokenRefusalSchema.safeParse(error.data) : null;
      return { kind: "token", refusal: parsed?.success ? parsed.data : null };
    }
    default:
      return null;
  }
}

// the objekt an offer's refusal names, null when it names none the offer shows a serial for
function refusedTokenName(refusal: OfferRefusal, offer: Parameters<typeof refusedOfferToken>[1]) {
  const item = refusedOfferToken(refusal, offer);
  return item === null
    ? null
    : {
        objekt: objektName(item.collection, item.attributes),
        serial: item.serial,
      };
}

/**
 * Why the claimer can't accept the poster's counter to their offer right now, in the words
 * `$acceptOffer` would refuse it with, naming the objekt when the counter shows its serial: one of
 * their own with why, or one of the listing's without.
 */
export function formatClaimerOfferRefusal(
  refusal: OfferRefusal<"to">,
  offer: { picks: ListingFeedItem[]; given: ListingFeedItem[] },
) {
  const token = refusedTokenName(refusal, offer);

  switch (refusal.code) {
    case "offer_expired":
      return m.trade_error_counter_expired();
    case "listing_updated":
      return m.trade_error_listing_updated();
    case "listing_full":
      return m.trade_error_listing_full();
    case "listing_unavailable":
      return m.trade_error_listing_unavailable();
    case "forbidden":
      return m.auth_error_forbidden();
    case "market_banned":
      return m.auth_error_market_banned();
    case "cosmo_not_linked":
      return m.auth_error_cosmo_required();
    case "cosmo_not_held":
      return m.auth_error_cosmo_not_held({ appName: env.VITE_APP_NAME });
    case "listing_pick_unavailable":
      return token === null
        ? m.listing_counter_refusal_pick_unknown()
        : m.listing_counter_refusal_pick(tokenInputs(token));
    case "claim_token_unavailable":
      return token === null
        ? m.listing_counter_refusal_token_unknown()
        : formatTokenRefusal(refusal.reason, token);
  }
}

/**
 * Why the poster can't accept an offer on their listing right now, in the
 * words `$acceptOffer` would refuse it with, told to the poster and naming
 * the objekt the refusal names when the offer shows its serial
 * (refusedOfferToken()): one of their picks that's in another trade, which
 * names the claimer of `holder`'s trade from the listing when that trade
 * holds it, or that they can't give, or one of the claimer's, without why.
 * The claimer's counter to the poster's counter is named a counter.
 */
export function formatOfferRefusal(
  refusal: OfferRefusal<"from">,
  offer: {
    picks: ListingFeedItem[];
    given: ListingFeedItem[];
    parentId: string | null;
  },
  holder: string | null,
) {
  const counter = offer.parentId !== null;
  const token = refusedTokenName(refusal, offer);

  switch (refusal.code) {
    case "offer_expired":
      return (counter ? m.trade_error_counter_expired : m.trade_error_offer_expired)();
    case "listing_updated":
      return m.trade_error_listing_updated();
    case "listing_full":
      return m.trade_error_listing_full();
    case "cosmo_not_linked":
      return m.auth_error_cosmo_required();
    case "cosmo_not_held":
      return m.auth_error_cosmo_not_held({ appName: env.VITE_APP_NAME });
    case "offer_unavailable":
      if (token !== null) return formatPartnerTokenRefusal(token);
      return (counter ? m.trade_error_counter_unavailable : m.trade_error_offer_unavailable)();
    case "listing_pick_unavailable":
      if (token === null) {
        return (
          counter ? m.listing_poster_refusal_pick_live_counter : m.listing_poster_refusal_pick_live
        )();
      }
      return holder === null
        ? (counter
            ? m.listing_poster_refusal_pick_elsewhere_counter
            : m.listing_poster_refusal_pick_elsewhere)(tokenInputs(token))
        : (counter
            ? m.listing_poster_refusal_pick_with_counter
            : m.listing_poster_refusal_pick_with)({
            ...tokenInputs(token),
            name: holder,
          });
    case "claim_token_unavailable":
      if (token !== null) return formatTokenRefusal(refusal.reason, token);
      return (
        counter
          ? m.listing_poster_refusal_pick_unavailable_counter
          : m.listing_poster_refusal_pick_unavailable
      )();
  }
}
