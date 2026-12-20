import { useMetadataDialog } from "@/hooks/use-metadata-dialog";
import { m } from "@/i18n/messages";
import { objektQuery } from "@/lib/queries/objekt-queries";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import type { OfferAccountSerials, OfferSerials } from "@/lib/universal/trades";
import { cn } from "@/lib/utils";
import { MAX_OFFERED } from "@apollo/trades/caps";
import { accountName } from "@apollo/util";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { IconRefresh } from "@tabler/icons-react";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useId } from "react";
import { ObjektCardFace } from "../objekt/common";
import SelectableCard from "../trade-listings/selectable-card";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";
import {
  type OfferCard,
  type OfferPicks,
  type OfferSide,
  offerTones,
} from "./offer-picks";

const columns = {
  give: { arrow: "←", title: m.list_matches_you_have_they_want },
  get: { arrow: "→", title: m.list_matches_they_have_you_want },
} as const;

type OfferColumnsProps = {
  give: readonly string[];
  get: readonly string[];
  collections: Record<string, Objekt.Collection>;
  /** the first row's images load first */
  priority: boolean;
  /** how the cards are picked; without it they only open their collection */
  selection: OfferSelection | null;
};

export type OfferSelection = {
  /** the copy behind each card, by collection, the other party's per account */
  serials: OfferSerials;
  picks: OfferPicks;
  /**
   * The other party's account the `get` picks come from, whose cards alone
   * can be picked while it holds any; null leaves every account open.
   */
  account: OfferAccount | null;
  onToggle: (toggle: OfferToggle) => void;
};

// one of the other party's accounts, named as its cards are grouped
export type OfferAccount = Pick<OfferAccountSerials, "address" | "username">;

/**
 * A card picked or taken out: one of the viewer's, or one of the other
 * party's with the account its copy sits at, null only when taking out a
 * copy from an account they no longer offer.
 */
type OfferToggle =
  | { side: "give"; card: OfferCard }
  | { side: "get"; card: OfferCard; account: OfferAccount | null };

const cardGrid =
  "grid grid-cols-3 gap-1.5 sm:grid-cols-[repeat(auto-fill,minmax(110px,1fr))] sm:gap-2";

/**
 * What one side gives and the other gets, as two columns of cards: the
 * viewer's, then the other party's. With a selection, tapping a card adds
 * its copy to the offer or takes it out. A collection's cards share one copy
 * and one pick, so a collection shown twice is never offered twice. When
 * the other party links several accounts, their column groups its cards by
 * the account holding each copy, and an offer takes its copies from one.
 */
export function OfferColumns(props: OfferColumnsProps) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <OfferColumn side="give" {...props} />
      <OfferColumn side="get" {...props} />
    </div>
  );
}

function OfferColumn({
  side,
  priority,
  ...props
}: OfferColumnsProps & { side: OfferSide }) {
  const { selection } = props;
  const column = columns[side];
  const tone = offerTones[side];
  const slugs = props[side];
  const picked = selection?.picks[side];
  const cards = {
    side,
    collections: props.collections,
    selection,
    faded: slugs.some((slug) => picked?.has(slug)),
  };

  return (
    <div
      className={cn("flex flex-col gap-2 border-l-2 pl-2 sm:pl-3", tone.border)}
    >
      <div
        className={cn(
          "flex items-center gap-1.5 text-xxs font-semibold tracking-wider uppercase",
          tone.text,
        )}
      >
        <span>{column.arrow}</span>
        <span className="flex-1 truncate">{column.title()}</span>
        <span className="font-mono text-muted-foreground tabular-nums">
          {slugs.length}
        </span>
      </div>
      {selection !== null &&
      side === "get" &&
      selection.serials.get.length > 1 ? (
        <AccountGroups
          {...cards}
          slugs={slugs}
          selection={selection}
          priority={priority}
        />
      ) : (
        <OfferCards
          {...cards}
          slugs={slugs}
          account={side === "get" ? selection?.serials.get[0] : undefined}
          priority={priority}
        />
      )}
    </div>
  );
}

type OfferCardsProps = {
  side: OfferSide;
  /** the collections to show, all or some of the column's */
  slugs: readonly string[];
  collections: Record<string, Objekt.Collection>;
  /**
   * The other party's account a `get` card's copy sits at: undefined on
   * `give`, and for the collections no account of theirs can offer.
   */
  account: OfferAccountSerials | undefined;
  /** the column has a pick, which fades the cards that aren't one */
  faded: boolean;
  /** the first row's images load first */
  priority: boolean;
  selection: OfferSelection | null;
};

/**
 * The cards for some of a column's collections. A first row is three cards
 * on phones and up to six wider.
 */
function OfferCards({
  slugs,
  collections,
  priority,
  selection,
  ...card
}: OfferCardsProps) {
  return (
    <div className={cardGrid}>
      {slugs.map((slug, index) => {
        const collection = collections[slug];
        if (collection === undefined) {
          return (
            <span
              key={slug}
              className="grid aspect-photocard place-items-center rounded-md bg-muted p-1 text-center font-mono text-xxs break-all text-muted-foreground"
            >
              {slug}
            </span>
          );
        }
        const loads = priority && index < 6;
        return selection === null ? (
          <CollectionCard key={slug} collection={collection} priority={loads} />
        ) : (
          <PickableCard
            {...card}
            key={slug}
            slug={slug}
            collection={collection}
            selection={selection}
            priority={loads}
          />
        );
      })}
    </div>
  );
}

/**
 * One card of an offer being picked. It shows the copy picked for its
 * collection, else the copy a tap would pick: the viewer's on `give`, and
 * the one at `account` on `get`.
 */
function PickableCard({
  side,
  slug,
  collection,
  account,
  faded,
  priority,
  selection,
}: Pick<OfferCardsProps, "side" | "account" | "faded" | "priority"> & {
  slug: string;
  collection: Objekt.Collection;
  selection: OfferSelection;
}) {
  const picked = selection.picks[side];
  // a `get` copy at another of their accounts than the picks' can't join them
  const elsewhere =
    side === "get" &&
    selection.account !== null &&
    selection.account.address !== account?.address;
  const here = elsewhere ? undefined : picked.get(slug);
  const serials =
    side === "give" ? selection.serials.give : (account?.serials ?? {});
  const pick = here ?? serials[slug] ?? null;

  function toggle() {
    if (pick === null) return;
    const card = {
      tokenId: pick.tokenId,
      serial: pick.serial,
      slug,
      collection,
    };
    if (side === "give") {
      selection.onToggle({ side, card });
    } else if (account !== undefined || here !== undefined) {
      // a picked copy can always be taken out, even once its account is gone
      selection.onToggle({
        side,
        card,
        account:
          account === undefined
            ? null
            : { address: account.address, username: account.username },
      });
    }
  }

  return (
    <SelectableCard
      collection={collection}
      serial={pick?.serial}
      picked={here !== undefined}
      blocked={
        pick === null
          ? m.list_matches_card_unavailable()
          : elsewhere
            ? m.list_matches_card_other_account()
            : null
      }
      full={picked.size >= MAX_OFFERED}
      faded={faded}
      priority={priority}
      onToggle={toggle}
    />
  );
}

/**
 * The other party's column when they link several accounts: a group of
 * cards per account holding any of its collections, primary first, then
 * the collections none of them can offer. While the picks come from one
 * account, the others' groups say why their cards can't be picked.
 */
function AccountGroups({
  slugs,
  priority,
  ...cards
}: Omit<OfferCardsProps, "account" | "selection"> & {
  selection: OfferSelection;
}) {
  const { account, picks, serials } = cards.selection;
  // a picked copy stays in its account's group even once a refetch finds another
  const held = serials.get.flatMap((holder) => {
    const shown = slugs.filter(
      (slug) =>
        (holder.serials[slug] ?? null) !== null ||
        (account?.address === holder.address && picks.get.has(slug)),
    );
    return shown.length === 0 ? [] : [{ holder, shown }];
  });
  const grouped = new Set(held.flatMap(({ shown }) => shown));
  const none = slugs.filter((slug) => !grouped.has(slug));

  return (
    <div className="flex flex-col gap-3">
      {held.map(({ holder, shown }, index) => (
        <AccountGroup
          key={holder.address}
          heading={
            <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
              <img
                src="/cosmo.webp"
                alt=""
                className="aspect-square size-4 shrink-0 rounded-sm ring ring-border dark:ring-0"
              />
              <span className="truncate">@{accountName(holder.username)}</span>
            </span>
          }
          // the disabled cards leave the tab order, so the group carries why
          reason={
            account !== null && account.address !== holder.address
              ? m.list_matches_account_other({
                  name: `@${accountName(account.username)}`,
                })
              : null
          }
        >
          <OfferCards
            {...cards}
            slugs={shown}
            account={holder}
            priority={priority && index === 0}
          />
        </AccountGroup>
      ))}
      {none.length > 0 && (
        <AccountGroup heading={m.list_matches_account_none()} reason={null}>
          <OfferCards
            {...cards}
            slugs={none}
            account={undefined}
            priority={priority && held.length === 0}
          />
        </AccountGroup>
      )}
    </div>
  );
}

/**
 * One group of the other party's cards, named by its heading, with why its
 * cards can't be picked when they can't.
 */
function AccountGroup({
  heading,
  reason,
  children,
}: {
  heading: ReactNode;
  reason: string | null;
  children: ReactNode;
}) {
  const headingId = useId();
  const reasonId = useId();
  return (
    <div
      role="group"
      aria-labelledby={headingId}
      aria-describedby={reason === null ? undefined : reasonId}
      className="flex flex-col gap-1.5"
    >
      <span id={headingId} className="text-xs text-muted-foreground">
        {heading}
      </span>
      {reason !== null && (
        <p id={reasonId} className="text-xs text-muted-foreground">
          {reason}
        </p>
      )}
      {children}
    </div>
  );
}

/**
 * A card that can't be picked, which opens its collection's details.
 */
function CollectionCard({
  collection,
  priority,
}: {
  collection: Objekt.Collection;
  priority: boolean;
}) {
  const queryClient = useQueryClient();
  const { open } = useMetadataDialog();

  return (
    <div className="@container">
      <button
        type="button"
        aria-label={`${collection.member} ${collection.collectionNo}`}
        onClick={() => {
          queryClient.setQueryData(
            objektQuery(collection.slug).queryKey,
            collection,
          );
          open(collection.slug);
        }}
        style={{ "--objekt-background-color": collection.backgroundColor }}
        className="relative block aspect-photocard w-full cursor-pointer overflow-hidden rounded-photocard bg-secondary outline-2 -outline-offset-2 outline-transparent transition-[outline-color] duration-150 hover:outline-(--objekt-background-color) focus-visible:outline-offset-2 focus-visible:outline-cosmo"
      >
        <ObjektCardFace collection={collection} priority={priority} />
      </button>
    </div>
  );
}

/**
 * What the bar counts: how many copies each side of a direct offer gives, up to MAX_OFFERED, or
 * each side of a counter on a listing in the listing's own words.
 */
type OfferBarCounts =
  | { kind: "copies"; give: number; get: number }
  | { kind: "listing"; summary: ReactNode };

type OfferBarProps = {
  /** above the counts, naming who the offer goes to */
  eyebrow?: ReactNode;
  counts: OfferBarCounts;
  help: string;
  /** the bar's buttons, the primary one last */
  children: ReactNode;
};

/**
 * The bar pinned under an offer's cards: how many copies each side gives, or what a counter on a
 * listing counts, a line on how picking works, or that a side is full, and the buttons that act
 * on it. Phones stack the three, tablets put the counts and buttons on one row over the line, and
 * desktops fit everything on one row.
 * On phones the buttons are 44px tall and the primary one stretches, which the callers' buttons
 * set.
 */
export function OfferBar({ eyebrow, counts, help, children }: OfferBarProps) {
  return (
    <div className="flex w-full flex-col gap-2 md:flex-row md:flex-wrap md:items-center md:gap-x-4 lg:flex-nowrap">
      <div className="flex shrink-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
        {eyebrow !== undefined && (
          <span className="text-xxs font-medium tracking-widest text-muted-foreground uppercase">
            {eyebrow}
          </span>
        )}
        {counts.kind === "listing" ? (
          counts.summary
        ) : (
          <span className="text-sm font-medium tabular-nums">
            <ParaglideMessage
              message={m.list_matches_offer_counts}
              inputs={{ give: counts.give, get: counts.get }}
              markup={{
                give: ({ children }) => (
                  <span className={offerTones.give.text}>{children}</span>
                ),
                get: ({ children }) => (
                  <span className={offerTones.get.text}>{children}</span>
                ),
              }}
            />
          </span>
        )}
      </div>
      {/* a full side's greyed cards say why here, read out as it fills */}
      <p
        aria-live="polite"
        className="text-xs text-muted-foreground md:order-last md:basis-full lg:order-none lg:min-w-0 lg:flex-1"
      >
        {counts.kind === "copies" &&
        (counts.give >= MAX_OFFERED || counts.get >= MAX_OFFERED)
          ? m.list_matches_offer_full({ count: MAX_OFFERED })
          : help}
      </p>
      <div className="flex shrink-0 gap-2 md:ml-auto">{children}</div>
    </div>
  );
}

// an offer's cards while the copies behind them load
export function OfferColumnsSkeleton() {
  return (
    <div className={cardGrid}>
      {Array.from({ length: 6 }, (_, i) => (
        // the photocard radius is sized against a container
        <div key={i} className="@container">
          <Skeleton className="aspect-photocard w-full rounded-photocard" />
        </div>
      ))}
    </div>
  );
}

// the copies behind an offer's cards failed to load
export function OfferColumnsError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-sm text-muted-foreground">
        {m.list_matches_serials_error()}
      </p>
      <Button variant="outline" size="sm" onClick={onRetry}>
        <IconRefresh /> {m.common_retry()}
      </Button>
    </div>
  );
}
