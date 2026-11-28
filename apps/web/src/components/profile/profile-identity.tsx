import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { m } from "@/i18n/messages";
import { getLocale } from "@/i18n/runtime";
import type { LinkedCosmo } from "@/lib/universal/cosmo-accounts";
import { cn } from "@/lib/utils";
import { isEqual } from "@apollo/util";
import {
  IconBrandDiscordFilled,
  IconBrandX,
  IconChevronDown,
  IconChevronRight,
  IconExternalLink,
} from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { toast } from "sonner";
import { useCopyToClipboard } from "usehooks-ts";
import { capsule } from "./capsule";

type Props = {
  modhaus: boolean;
  // the address of the profile on screen
  address: string;
  // every COSMO account the profile's user links, primary first; empty when unverified
  accounts: readonly LinkedCosmo[];
  // social handles the user chose to show
  discord: string | undefined;
  twitter: string | undefined;
};

const row = "flex min-h-12 items-center gap-3 rounded-sm px-2 md:min-h-10";
const linkRow = cn(
  row,
  "transition-colors outline-none hover:bg-accent focus-visible:bg-accent",
);

/**
 * Every mark on a profile, as glyphs in one capsule. A click or tap opens a
 * popover that spells each out, so touch gets what a pointer gets: a row
 * per verified COSMO account the user links, each other one linking to its
 * own profile, then their socials. Nothing renders when the profile has no
 * marks.
 */
export default function ProfileIdentity({
  modhaus,
  address,
  accounts,
  discord,
  twitter,
}: Props) {
  const [open, setOpen] = useState(false);
  const verified = accounts.length > 0;
  const socials = discord !== undefined || twitter !== undefined;

  if (!modhaus && !verified && !socials) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className={cn(capsule, "gap-1.5")}
        aria-label={new Intl.ListFormat(getLocale(), { type: "unit" }).format(
          [
            modhaus && m.profile_badge_modhaus(),
            verified &&
              m.profile_cosmo_accounts_aria({
                count: accounts.length,
                names: new Intl.ListFormat(getLocale()).format(
                  accounts.map((account) => account.username),
                ),
              }),
            discord !== undefined && `${m.aria_discord()} ${discord}`,
            twitter !== undefined && `${m.aria_twitter()} @${twitter}`,
          ].filter((mark) => mark !== false),
        )}
      >
        {modhaus && (
          <img
            aria-hidden
            className="size-4 opacity-70 invert dark:invert-0"
            src="/modhaus.png"
            alt=""
          />
        )}
        {verified && (
          <img
            aria-hidden
            className="size-4 rounded-sm"
            src="/cosmo.webp"
            alt=""
          />
        )}
        {discord !== undefined && (
          <IconBrandDiscordFilled aria-hidden className="size-4" />
        )}
        {twitter !== undefined && <IconBrandX aria-hidden className="size-4" />}
        <IconChevronDown
          aria-hidden
          className="size-3 transition-transform group-data-popup-open:rotate-180"
        />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 gap-0 p-1">
        {modhaus && (
          <div className={row}>
            <img
              aria-hidden
              className="size-4 shrink-0 invert dark:invert-0"
              src="/modhaus.png"
              alt=""
            />
            <span className="font-medium">{m.profile_badge_modhaus()}</span>
          </div>
        )}
        {modhaus && verified && <Separator />}
        {verified && (
          <CosmoAccounts
            address={address}
            accounts={accounts}
            onNavigate={() => setOpen(false)}
          />
        )}
        {(modhaus || verified) && socials && <Separator />}
        <SocialRows discord={discord} twitter={twitter} />
      </PopoverContent>
    </Popover>
  );
}

/**
 * The popover's rows for the socials the user chose to show: Discord copies
 * its handle, X opens the profile.
 */
function SocialRows({ discord, twitter }: Pick<Props, "discord" | "twitter">) {
  const [_, copy] = useCopyToClipboard();
  return (
    <>
      {discord !== undefined && (
        <div className={cn(row, "pe-1")}>
          <IconBrandDiscordFilled
            role="img"
            aria-label={m.aria_discord()}
            className="size-4 shrink-0"
          />
          <span className="min-w-0 flex-1 truncate font-medium">{discord}</span>
          <Button
            variant="ghost"
            size="xs"
            className="text-muted-foreground max-md:h-10 max-md:px-3"
            aria-label={m.profile_copy_discord()}
            onClick={() => {
              void copy(discord);
              toast.success(m.toast_discord_handle_copied());
            }}
          >
            {m.common_copy()}
          </Button>
        </div>
      )}
      {twitter !== undefined && (
        <a
          href={`https://x.com/${twitter}`}
          target="_blank"
          rel="noopener noreferrer"
          className={linkRow}
        >
          <IconBrandX
            role="img"
            aria-label={m.aria_twitter()}
            className="size-4 shrink-0"
          />
          <span className="min-w-0 flex-1 truncate font-medium">
            @{twitter}
          </span>
          <IconExternalLink
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground"
          />
        </a>
      )}
    </>
  );
}

/**
 * The popover's COSMO rows under their caption: the profile's own account
 * as a plain row, every other one linking to its profile.
 */
function CosmoAccounts({
  address,
  accounts,
  onNavigate,
}: Pick<Props, "address" | "accounts"> & { onNavigate: () => void }) {
  const captionId = useId();
  return (
    <div role="group" aria-labelledby={captionId}>
      <div
        id={captionId}
        className="flex h-8 items-center px-2 text-xs text-muted-foreground"
      >
        {m.profile_cosmo_accounts({ count: accounts.length })}
      </div>
      {accounts.map((account) =>
        isEqual(account.address, address) ? (
          <div key={account.address} className={row}>
            <AccountLabel
              account={account}
              pill={account.isPrimary && accounts.length > 1}
            />
          </div>
        ) : (
          <Link
            key={account.address}
            to="/@{$username}"
            params={{ username: account.username }}
            className={linkRow}
            onClick={onNavigate}
          >
            <AccountLabel
              account={account}
              pill={account.isPrimary && accounts.length > 1}
            />
            <IconChevronRight
              aria-hidden
              className="size-4 shrink-0 text-muted-foreground"
            />
          </Link>
        ),
      )}
    </div>
  );
}

// a COSMO account's logo and name, with the primary's pill when it has others
function AccountLabel({
  account,
  pill,
}: {
  account: LinkedCosmo;
  pill: boolean;
}) {
  return (
    <>
      <img
        className="size-4 shrink-0 rounded-sm"
        src="/cosmo.webp"
        alt={m.common_cosmo()}
      />
      <span className="min-w-0 flex-1 truncate font-medium">
        {account.username}
      </span>
      {pill && <Badge variant="pill">{m.account_cosmo_primary()}</Badge>}
    </>
  );
}

function Separator() {
  return <div aria-hidden className="-mx-1 my-1 h-px bg-border" />;
}
