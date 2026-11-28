import { m } from "@/i18n/messages";
import { listMatchesQuery } from "@/lib/queries/objekt-queries";
import { offerSerialsQuery } from "@/lib/queries/trades";
import type { TradePartner } from "@/lib/universal/lists";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import { cn } from "@/lib/utils";
import {
  IconArrowsExchange,
  IconArrowUpRight,
  IconChevronRight,
} from "@tabler/icons-react";
import {
  QueryErrorResetBoundary,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { type ReactNode, Suspense, useEffect } from "react";
import { ErrorBoundary } from "react-error-boundary";
import UserAvatar from "../profile/user-avatar";
import {
  type OfferAccount,
  OfferColumns,
  OfferColumnsError,
  OfferColumnsSkeleton,
  type OfferSelection,
} from "../trades/offer-picker";
import {
  type OfferPicks,
  type OfferSide,
  offerTones,
} from "../trades/offer-picks";
import { Skeleton } from "../ui/skeleton";

/**
 * The partner whose matches are open, the copies picked from them, and the
 * account of theirs those copies come from, null while none is picked.
 */
export type MatchOffer = {
  partner: TradePartner;
  account: OfferAccount | null;
} & OfferPicks;

type Props = {
  id: string;
  name: string;
  /** the viewer's account an offer gives from, undefined when they link none */
  address: string | undefined;
  offer: MatchOffer | null;
  onExpand: (partner: TradePartner) => void;
  onToggle: OfferSelection["onToggle"];
  /** the partner no longer offers the account the get picks came from */
  onPartnerAccountGone: () => void;
};

export default function ListMatchesContent({
  id,
  name,
  address,
  offer,
  onExpand,
  onToggle,
  onPartnerAccountGone,
}: Props) {
  const { data } = useSuspenseQuery(listMatchesQuery(id));

  if (data.partners.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">{m.list_matches_empty()}</p>
    );
  }

  return (
    <ul className="flex flex-col divide-y divide-border overflow-clip rounded-md border">
      {data.partners.map((partner, index) => {
        // only the open partner has picks
        const picks = offer?.partner.userId === partner.userId ? offer : null;
        return (
          <PartnerRow
            key={partner.userId}
            partner={partner}
            rank={index + 1}
            expanded={picks !== null}
            onExpand={() => onExpand(partner)}
          >
            {picks !== null && (
              <QueryErrorResetBoundary>
                {({ reset }) => (
                  <ErrorBoundary
                    onReset={reset}
                    fallbackRender={({ resetErrorBoundary }) => (
                      <OfferColumnsError onRetry={resetErrorBoundary} />
                    )}
                  >
                    <Suspense fallback={<OfferColumnsSkeleton />}>
                      {address === undefined ? (
                        // without a COSMO account there is nothing to give, so the cards only open their collection
                        <PartnerMatches
                          listName={name}
                          partner={partner}
                          collections={data.collections}
                          selection={null}
                        />
                      ) : (
                        <PartnerOffer
                          listId={id}
                          listName={name}
                          address={address}
                          partner={partner}
                          collections={data.collections}
                          picks={picks}
                          onToggle={onToggle}
                          onPartnerAccountGone={onPartnerAccountGone}
                        />
                      )}
                    </Suspense>
                  </ErrorBoundary>
                )}
              </QueryErrorResetBoundary>
            )}
          </PartnerRow>
        );
      })}
    </ul>
  );
}

type PartnerRowProps = {
  partner: TradePartner;
  rank: number;
  expanded: boolean;
  onExpand: () => void;
  /** the partner's matches, shown while expanded */
  children: ReactNode;
};

function PartnerRow({
  partner,
  rank,
  expanded,
  onExpand,
  children,
}: PartnerRowProps) {
  const overlapHave = new Set(
    partner.matches.flatMap((match) => match.theyHaveIWant),
  ).size;
  const overlapWant = new Set(
    partner.matches.flatMap((match) => match.iHaveTheyWant),
  ).size;

  return (
    <li className={cn(expanded && "bg-muted/40")}>
      <button
        type="button"
        onClick={onExpand}
        aria-expanded={expanded}
        className="flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-muted/60"
      >
        <span className="w-6 shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
          {String(rank).padStart(2, "0")}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-x-3 gap-y-2 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <UserAvatar
              username={partner.username}
              avatar={partner.user.avatar}
              className="size-7 sm:size-9"
            />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">
              {partner.username}
            </span>
          </div>
          <MatchSignature have={overlapHave} want={overlapWant} />
        </div>
        <IconChevronRight
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform",
            expanded && "rotate-90",
          )}
        />
      </button>

      {expanded && (
        <div className="flex flex-col gap-5 border-t border-border px-2 py-3 sm:px-3">
          {children}
        </div>
      )}
    </li>
  );
}

type PartnerMatchesProps = {
  listName: string;
  partner: TradePartner;
  collections: Record<string, Objekt.Collection>;
};

/**
 * The copies behind the partner's cards, read once for all of their lists,
 * the viewer's from their account `address`, so the viewer can pick them
 * into an offer.
 */
function PartnerOffer({
  listId,
  address,
  picks,
  onToggle,
  onPartnerAccountGone,
  ...props
}: PartnerMatchesProps & {
  listId: string;
  address: string;
  picks: MatchOffer;
  onToggle: OfferSelection["onToggle"];
  onPartnerAccountGone: () => void;
}) {
  const { data: serials } = useSuspenseQuery(
    offerSerialsQuery(listId, props.partner.userId, address),
  );
  // picks from an account a refetch no longer offers could neither be taken out nor sent
  const gone =
    picks.account !== null &&
    !serials.get.some((account) => account.address === picks.account?.address);
  useEffect(() => {
    if (gone) onPartnerAccountGone();
  }, [gone, onPartnerAccountGone]);

  return (
    <PartnerMatches
      {...props}
      selection={{ serials, picks, account: picks.account, onToggle }}
    />
  );
}

/**
 * Each of the partner's matching lists, with what each side would give.
 */
function PartnerMatches({
  listName,
  partner,
  collections,
  selection,
}: PartnerMatchesProps & { selection: OfferSelection | null }) {
  return partner.matches.map((match, index) => (
    <div key={match.listId} className="flex flex-col gap-2">
      <div className="flex items-center justify-between text-xs">
        <span>{listName}</span>

        <Link
          to="/@{$username}/list/$slug"
          params={{
            username: partner.username,
            slug: match.listSlug,
          }}
          className="flex items-center justify-end gap-1.5 text-muted-foreground transition-colors hover:text-foreground"
        >
          <span>{match.listName}</span>
          <IconArrowUpRight className="size-3.5" />
        </Link>
      </div>
      <OfferColumns
        give={match.iHaveTheyWant}
        get={match.theyHaveIWant}
        collections={collections}
        priority={index === 0}
        selection={selection}
      />
    </div>
  ));
}

type MatchSignatureProps = {
  have: number;
  want: number;
};

function MatchSignature({ have, want }: MatchSignatureProps) {
  return (
    <div className="flex shrink-0 items-center gap-1.5 text-xs">
      <MatchChip value={have} label={m.list_matches_have_label()} tone="get" />
      <IconArrowsExchange className="size-3.5 text-muted-foreground" />
      <MatchChip value={want} label={m.list_matches_want_label()} tone="give" />
    </div>
  );
}

function MatchChip({
  value,
  label,
  tone,
}: {
  value: number;
  label: string;
  /** what they have is what you'd get, what they want is what you'd give */
  tone: OfferSide;
}) {
  const c = offerTones[tone];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5",
        c.border,
        c.bg,
        c.text,
      )}
    >
      <span className="font-mono font-semibold tabular-nums">{value}</span>
      <span className="text-xxs tracking-wider uppercase">{label}</span>
    </span>
  );
}

export function ListMatchesSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-16 w-full" />
    </div>
  );
}
