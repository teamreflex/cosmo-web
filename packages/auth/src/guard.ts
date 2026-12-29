import * as z from "zod";
import { can } from "./index";
import type { Role } from "./index";

/**
 * Each role holds every permission of the roles ranked below it, so a lower
 * rank never means more permissions. A tester holds the same as a user.
 */
const roleRanks = {
  user: 0,
  tester: 1,
  moderator: 2,
  admin: 3,
} as const satisfies Record<Role, number>;

/**
 * Whether moving from one role to the other takes permissions away.
 */
export function isDemotion(from: Role, to: Role) {
  return roleRanks[to] < roleRanks[from];
}

/**
 * A comma-separated list of email domains, trimmed and lowercased. Empty
 * entries are dropped, so an empty or unset value protects nobody.
 */
export function parseEmailDomains(value: string | undefined): ReadonlySet<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((domain) => domain.trim().toLowerCase())
      .filter((domain) => domain !== ""),
  );
}

/**
 * Whether the email's domain is one of `domains`. Matching is exact: a
 * subdomain or a lookalike only matches when it is listed itself.
 */
export function hasEmailDomain(email: string, domains: ReadonlySet<string>) {
  return domains.has(email.slice(email.lastIndexOf("@") + 1).toLowerCase());
}

/**
 * Better Auth gives a Twitter account with no confirmed email a placeholder
 * under the reserved `.invalid` TLD (`<id>@twitter.placeholder.invalid`).
 * Sign-ins that would write one are refused, but older accounts still hold
 * the Twitter username it used to fall back to. Neither can receive mail.
 * Nor can an address over 254 characters, the longest SMTP carries, and Better Auth itself
 * accepts an email of any length.
 */
export function hasDeliverableEmail(email: string) {
  return z.email().max(254).safeParse(email).success && !email.toLowerCase().endsWith(".invalid");
}

/**
 * Whether the account has an address mail can go to: a verified one, or an unverified one that
 * `hasDeliverableEmail()` accepts.
 */
export function hasMailableEmail(account: { email: string; emailVerified: boolean }) {
  return account.emailVerified || hasDeliverableEmail(account.email);
}

/**
 * Whether nobody may ban, unban or re-role the account. Only a verified email
 * counts: sign-up doesn't require verification, so anyone could otherwise
 * register on a protected domain and become unbannable.
 */
export function isProtectedAccount(
  account: { email: string; emailVerified: boolean },
  domains: ReadonlySet<string>,
) {
  return account.emailVerified && hasEmailDomain(account.email, domains);
}

/**
 * Whether the role can ban anyone, from the app or the market.
 */
export function canBanUsers(role: Role) {
  return can(role, { user: ["ban"] }) || can(role, { user: ["market-ban"] });
}

/**
 * Whether the account is protected, as `viewer` may learn it: only roles that can ban, from the app
 * or the market, are told, so nobody else can map out which accounts are protected.
 * Null for everyone else.
 */
export function protectionFor(
  viewer: Role,
  account: { email: string; emailVerified: boolean },
  domains: ReadonlySet<string>,
) {
  return canBanUsers(viewer) ? isProtectedAccount(account, domains) : null;
}

/**
 * Whether the ban still applies. The admin plugin lifts a lapsed ban only at
 * the user's next sign-in, so `banned` can stay true after it expires.
 */
export function isBanActive(
  user: { banned: boolean; banExpires: Date | null },
  now: Date = new Date(),
) {
  return user.banned && (user.banExpires === null || user.banExpires > now);
}

/**
 * A staff change to an account's access or role.
 */
export type UserChange = { kind: "ban" } | { kind: "unban" } | { kind: "set-role"; role: Role };

export type UserChangeRefusal = "protected-user" | "self-ban" | "self-demotion";

type UserChangeCheck = {
  caller: { id: string; role: Role };
  target: { id: string; email: string; emailVerified: boolean };
  change: UserChange;
  protectedDomains: ReadonlySet<string>;
};

/**
 * Why a staff member who holds the permission still may not make the change,
 * or null when they may. Nobody, admins included, can change a protected
 * account, and nobody can ban themselves or lower their own role.
 */
export function userChangeRefusal({
  caller,
  target,
  change,
  protectedDomains,
}: UserChangeCheck): UserChangeRefusal | null {
  if (isProtectedAccount(target, protectedDomains)) {
    return "protected-user";
  }

  if (change.kind === "ban" && target.id === caller.id) {
    return "self-ban";
  }

  if (
    change.kind === "set-role" &&
    target.id === caller.id &&
    isDemotion(caller.role, change.role)
  ) {
    return "self-demotion";
  }

  return null;
}

export type BanState = {
  banned: boolean;
  banExpires: Date | null;
};

export type CosmoLinkRefusal = "linked-elsewhere" | "banned";

/**
 * The user a COSMO address is linked to.
 */
export type CosmoLinkOwner = BanState & { id: string };

type CosmoLinkCheck = {
  callerId: string;
  owner: CosmoLinkOwner | null;
  now: Date;
};

/**
 * Why the caller may not link a COSMO address, or null when nobody holds it
 * or the caller already does. Callers decide whether to reveal a ban, since
 * it says something about the owner.
 */
export function cosmoLinkRefusal({
  callerId,
  owner,
  now,
}: CosmoLinkCheck): CosmoLinkRefusal | null {
  if (owner === null || owner.id === callerId) {
    return null;
  }

  return isBanActive(owner, now) ? "banned" : "linked-elsewhere";
}
