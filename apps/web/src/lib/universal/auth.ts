import type { MarketBan } from "@apollo/auth/market-ban";
import type { CollectionDataSource } from "@apollo/util";

export type PublicUser = {
  id: string;
  username: string | undefined;
  // R2 key of the profile picture, null when the user has none
  avatar: string | null;
  gridColumns: number;
  collectionMode: CollectionDataSource;
  social: {
    discord: string | undefined;
    twitter: string | undefined;
  };
  showSocials: boolean;
} & { __brand: "PublicUser" };

/**
 * The signed-in user's own account. It carries settings that other users'
 * payloads leave out, since the display currency hints at a user's country.
 */
export type CurrentUser = PublicUser & {
  currency: string;
  // opt-out bitmask over EMAIL_NOTIFICATION_BITS in @apollo/trades/notifications
  emailNotifications: number;
  // stops them starting trades; null when no market ban is in force
  marketBan: MarketBan | null;
};

/**
 * The `error` Better Auth puts on the error callback URL when an OAuth sign-in
 * is refused for lacking an email.
 */
export const EMAIL_REQUIRED_ERROR = "email_required";
