import { useInvalidateListing } from "@/hooks/use-invalidate-listing";
import { type PickerRow, type Picks, useListingPicks } from "@/hooks/use-listing-picks";
import { useLinksSeveral } from "@/hooks/use-user-state";
import { m } from "@/i18n/messages";
import { claimFailure, offerTokenRefusal } from "@/lib/client/errors/trades";
import {
  describeCounterDiff,
  namedItem,
  objektName,
  takesAmount,
} from "@/lib/client/trade-listings";
import { formatOfferError } from "@/lib/client/trades";
import { $counterListingOffer } from "@/lib/functions/trade-listings";
import { counterContextQuery, tradesKey } from "@/lib/queries/trades";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import {
  acceptanceOf,
  type CounterContext,
  type CounterDiff,
  counterDiff,
  type ListingAt,
  toTradeWant,
} from "@/lib/universal/trade-listings";
import { track } from "@/lib/utils";
import type { TradeSide } from "@apollo/database/web/types";
import { optionUnitsLeft, unitsLeft } from "@apollo/trades/allocate";
import { claimTerms } from "@apollo/trades/lifecycle";
import { amountSchema, toNumeric } from "@apollo/trades/payment";
import type { ObjektAttributes } from "@apollo/trades/range";
import { OFFER_WINDOW } from "@apollo/trades/timers";
import { formatSerial } from "@apollo/util";
import { IconRefresh } from "@tabler/icons-react";
import {
  QueryErrorResetBoundary,
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, Suspense, useRef, useState } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { toast } from "sonner";
import ResponsiveSheet from "../responsive-sheet";
import { WantRows } from "../trade-listings/allocation-picker";
import ListingUnits, { UnitCounts } from "../trade-listings/listing-units";
import ObjektStrip from "../trade-listings/objekt-strip";
import { ProposedPayment } from "../trade-listings/offer-amount";
import SideHeading from "../trade-listings/side-heading";
import { PoolGrid } from "../trade-listings/you-get";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";
import { Spinner } from "../ui/spinner";
import { OfferBar } from "./offer-picker";

type Props = {
  tradeId: string;
  /** the other party, who the counter goes to */
  name: string;
  /** whether the offer being answered is itself a counter */
  counter: boolean;
  /** the viewer's account the offer pinned, named for a viewer who links several */
  account: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * The counter to a pending offer on a listing, from whichever party it waits on: the listing at the
 * offer's option from the viewer's side, seeded with the offer's terms.
 * Both pick the claimer's objekts from the claimer's pinned account, and both see the picked ones
 * that can't be traded now marked, never why.
 * Sending ends the offer as countered and opens the counter's page.
 */
export default function ListingCounterSheet({
  tradeId,
  name,
  counter,
  account,
  open,
  onOpenChange,
}: Props) {
  const several = useLinksSeveral();
  const [pending, setPending] = useState(false);
  const queryClient = useQueryClient();
  const invalidateListing = useInvalidateListing();
  const moveOn = () => {
    onOpenChange(false);
    void queryClient.invalidateQueries({ queryKey: tradesKey });
    void invalidateListing();
  };

  return (
    <ResponsiveSheet
      title={m.trade_page_counter_title()}
      badge={
        <span className="min-w-0 truncate text-xs text-muted-foreground">
          {several && account !== null
            ? m.trade_page_counter_badge_accounts({ mine: account, name })
            : m.trade_page_counter_badge({ name })}
        </span>
      }
      closeDisabled={pending}
      open={open}
      onOpenChange={(next) => {
        if (!pending) onOpenChange(next);
      }}
    >
      <QueryErrorResetBoundary>
        {({ reset }) => (
          <ErrorBoundary
            onReset={reset}
            // a read refused because the offer or its listing moved on closes as a refused Send does
            onError={(error) => {
              if (error instanceof Error && closesSheet(error)) {
                toast.error(formatCounterError(error, [], counter));
                moveOn();
              }
            }}
            fallbackRender={({ error, resetErrorBoundary }) => (
              <div className="flex flex-wrap items-center gap-3 px-4 py-6 md:px-5">
                <p className="text-sm text-muted-foreground">
                  {error instanceof Error
                    ? formatCounterError(error, [], counter)
                    : m.error_unknown()}
                </p>
                <Button variant="outline" size="sm" onClick={resetErrorBoundary}>
                  <IconRefresh /> {m.common_retry()}
                </Button>
              </div>
            )}
          >
            <Suspense fallback={<CounterSkeleton />}>
              <CounterForm
                tradeId={tradeId}
                name={name}
                counter={counter}
                onPending={setPending}
                onClose={() => onOpenChange(false)}
                onMovedOn={moveOn}
              />
            </Suspense>
          </ErrorBoundary>
        )}
      </QueryErrorResetBoundary>
    </ResponsiveSheet>
  );
}

function CounterSkeleton() {
  return (
    <div className="flex flex-col gap-4 px-4 py-4 md:px-5">
      <Skeleton className="h-16 w-full" />
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    </div>
  );
}

// an objekt the sheet can name in a refusal or in what the counter changes
type Named = {
  tokenId: number;
  serial: number | null;
  collection: Objekt.Collection | null;
  attributes: ObjektAttributes;
};

/**
 * A refused read or Send as the sheet words it: a changed listing asks to check its terms before
 * countering, and the rest name the copy or the offer or counter being answered
 * (formatOfferError()).
 */
function formatCounterError(
  error: Error,
  copies: Parameters<typeof formatOfferError>[1],
  counter: boolean,
) {
  return error.message === "listing_updated"
    ? m.trade_page_listing_counter_updated()
    : formatOfferError(error, copies, counter);
}

const closingRefusals = new Set([
  "listing_updated",
  "listing_closed",
  "listing_unavailable",
  "trade_status_changed",
  "offer_expired",
]);

/**
 * Whether a refusal leaves the picks answering nothing, so the sheet closes and the page refetches:
 * the listing or the offer moved on, or the offer is refused without naming an objekt, which it
 * would be whatever is picked.
 */
function closesSheet(error: Error) {
  return (
    closingRefusals.has(error.message) ||
    (error.message === "offer_unavailable" && offerTokenRefusal(error) === null)
  );
}

/**
 * The counter as the viewer builds it, read once from its context.
 * A refusal that names an objekt takes it out of the picks and says which; one that leaves the
 * picks answering nothing closes the sheet (closesSheet()).
 */
function CounterForm({
  tradeId,
  name,
  counter,
  onPending,
  onClose,
  onMovedOn,
}: {
  tradeId: string;
  name: string;
  counter: boolean;
  onPending: (pending: boolean) => void;
  onClose: () => void;
  onMovedOn: () => void;
}) {
  const {
    data: { listing, claimer, offer, by },
  } = useSuspenseQuery(counterContextQuery(tradeId));
  const queryClient = useQueryClient();
  const invalidateListing = useInvalidateListing();
  const navigate = useNavigate();
  const sending = useRef(false);
  const rows = listing.wants.map((want): PickerRow => ({
    want,
    trade: toTradeWant(want),
  }));
  const picks = useListingPicks(listing, claimer.option, rows, acceptanceOf(listing), {
    units: offer.units,
    offered: offer.offered,
    picked: offer.picked,
  });
  const terms = useCounterAmount(listing, by, offer.amount);

  // every objekt the sheet shows, which a refusal or the change summary names
  const known = new Map<number, Named>([
    ...listing.items.map((item): [number, Named] => [item.tokenId, item]),
    ...[...offer.picked, ...(picks?.picked ?? [])]
      .flat()
      .map((pick): [number, Named] => [pick.tokenId, pick]),
  ]);

  const send = useMutation({
    mutationFn: $counterListingOffer,
    onSuccess: async (counter) => {
      track("offer-counter");
      toast.success(m.trade_page_counter_sent());
      onClose();
      // marked stale only, so this sheet's context doesn't refetch the offer it just ended
      void queryClient.invalidateQueries({
        queryKey: tradesKey,
        refetchType: "none",
      });
      await navigate({ to: "/trade/$id", params: { id: counter.tradeId } });
      await invalidateListing();
    },
    onError: (error) => {
      const failure = claimFailure(error);
      const taken =
        failure?.kind === "pick" && failure.tokenId !== null
          ? known.get(failure.tokenId)
          : undefined;
      toast.error(
        taken === undefined
          ? formatCounterError(error, [...known.values()].map(namedItem), counter)
          : m.listing_confirm_pick_title({
              objekt: objektName(taken.collection, taken.attributes),
              serial: taken.serial === null ? "" : formatSerial(taken.serial),
            }),
      );
      if (taken !== undefined) picks?.dropOffered(taken.tokenId);
      // the caller's own objekt, or the claimer's when the poster counters
      const refused = offerTokenRefusal(error);
      if (refused !== null) {
        picks?.dropOffered(refused.tokenId);
        picks?.dropPicked(refused.tokenId);
      }
      if (closesSheet(error)) onMovedOn();
    },
    onSettled: () => {
      sending.current = false;
      onPending(false);
    },
  });

  if (picks === null) return null;

  const diff = counterDiff(
    {
      units: offer.units,
      picks: offer.offered,
      given: offer.picked.flat().map((pick) => pick.tokenId),
      amount: offer.amount,
    },
    {
      units: picks.units,
      picks: picks.offered,
      given: picks.picked.flat().map((pick) => pick.tokenId),
      amount: terms.amount,
    },
  );
  const poster = by === "from";
  // the claimer's objekts that can't be traded now, marked for either side without a reason
  const unusable = new Set(claimer.unusable);
  const waiting = counterHelp(
    picks,
    listing.stop === "busy" ||
      picks.units >
        Math.min(
          optionUnitsLeft(rows.map((row) => row.trade)),
          listing.units.kind === "buy" ? unitsLeft(listing.units) : Infinity,
        ),
    picks.picked.some((row) => row.some((pick) => unusable.has(pick.tokenId))),
    terms.ready,
    diff,
  );

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-2 py-3 sm:p-4 md:px-5">
        {diff !== null && (
          <ChangeSummary
            diff={diff}
            name={(tokenId) => {
              const named = known.get(tokenId);
              return named === undefined
                ? m.notification_unknown_objekt()
                : [
                    objektName(named.collection, named.attributes),
                    named.serial === null ? [] : formatSerial(named.serial),
                  ]
                    .flat()
                    .join(" ");
            }}
            currency={listing.payment?.currency ?? null}
          />
        )}
        {picks.ratio !== null && (
          <ListingUnits ratio={picks.ratio} picks={picks} poster={poster} amount={terms.amount} />
        )}
        <div className="grid gap-6 md:grid-cols-2">
          <PoolSide
            listing={listing}
            picks={picks}
            poster={poster}
            payment={terms.field("from", picks.units)}
          />
          <RowsSide
            claimer={claimer}
            poster={poster}
            rows={rows}
            picks={picks}
            unusable={unusable}
            payment={terms.field("to", picks.units)}
          />
        </div>
      </div>
      <div className="flex shrink-0 border-t border-border px-4 py-3 md:px-5 md:py-3.5">
        <OfferBar
          counts={{
            kind: "listing",
            summary: (
              <UnitCounts
                picks={picks}
                poster={poster}
                amount={terms.amount}
                className="text-sm font-medium"
              />
            ),
          }}
          help={
            waiting ??
            (counter
              ? m.trade_page_listing_counter_help_counter
              : m.trade_page_listing_counter_help)({
              name,
              hours: OFFER_WINDOW / 3_600_000,
            })
          }
        >
          <Button
            variant="ghost"
            className="max-md:h-11"
            disabled={send.isPending}
            onClick={onClose}
          >
            {(counter ? m.trade_page_counter_back_counter : m.trade_page_counter_back)()}
          </Button>
          <Button
            variant="cosmo"
            className="max-md:h-11 max-md:flex-1"
            disabled={waiting !== null || send.isPending}
            onClick={() => {
              if (sending.current) return;
              sending.current = true;
              onPending(true);
              send.mutate({
                data: {
                  tradeId,
                  seen: listing.updatedAt,
                  units: picks.units,
                  picked: picks.offered,
                  rows: picks.picked.map((row) => row.map((pick) => pick.tokenId)),
                  amount: terms.sent,
                },
              });
            }}
          >
            {send.isPending && <Spinner />}
            {m.trade_page_counter_send()}
          </Button>
        </OfferBar>
      </div>
    </>
  );
}

/**
 * The counter's amount per unit, typed where the option's payment takes offers and seeded with the
 * offer's, else the listing's fixed price: what it resolves to (claimTerms(), null without a
 * payment), the amount sent, whether it can be sent, and the payment `sender` sends
 * (ProposedPayment).
 */
function useCounterAmount(listing: ListingAt, viewer: TradeSide, seeded: number | null) {
  const [amount, setAmount] = useState(seeded === null ? "" : toNumeric(seeded));
  const typed = amount.trim() === "" ? null : amountSchema.safeParse(amount);
  const proposed = takesAmount(listing) && typed?.success === true ? typed.data : undefined;
  const resolved = typed?.success === false ? null : claimTerms(listing, proposed);
  return {
    amount: resolved?.payment?.amount ?? null,
    sent: proposed === undefined ? undefined : amount.trim(),
    ready: resolved !== null,
    field: (sender: TradeSide, units: number) => (
      <ProposedPayment
        listing={listing}
        sender={sender}
        viewer={viewer}
        units={units}
        proposing={takesAmount(listing)}
        amount={amount}
        invalid={typed?.success === false}
        onAmount={setAmount}
      />
    ),
  };
}

/**
 * Why Send waits, which the bar says under the counts, or null once the counter can go. `full` when
 * it takes more units than the listing has left, as an offer sent before other trades started may.
 */
function counterHelp(
  picks: Picks,
  full: boolean,
  blocked: boolean,
  ready: boolean,
  diff: CounterDiff | null,
) {
  if (full) return m.trade_error_listing_full();
  if (picks.offered.length < picks.offeredCount) {
    return m.listing_detail_incomplete_offered({ count: picks.offeredCount });
  }
  if (blocked) return m.trade_page_listing_counter_unavailable();
  if (!picks.valid) return m.trade_page_listing_counter_incomplete();
  if (!ready) return m.trade_page_listing_counter_amount_needed();
  if (diff === null) return m.trade_error_counter_unchanged();
  return null;
}

/**
 * The poster's side: their pool objekts, which a listing with a ratio picks from and a bundle
 * gives whole, or a buy listing's payment, "You give" for the poster and "You get" for the
 * claimer.
 */
function PoolSide({
  listing,
  picks,
  poster,
  payment,
}: {
  listing: ListingAt;
  picks: Picks;
  poster: boolean;
  payment: ReactNode;
}) {
  const pooled = listing.units.kind === "pool";
  return (
    <section className="flex min-w-0 flex-col gap-3.5">
      <SideHeading
        tone={poster ? "have" : "want"}
        title={
          pooled
            ? (poster ? m.listing_detail_you_give_total : m.listing_detail_you_get)({
                count: picks.offeredCount,
              })
            : poster
              ? m.listing_detail_you_pay()
              : m.listing_detail_you_get_payment()
        }
        summary={
          pooled && picks.ratio !== null
            ? m.listing_detail_picked({
                picked: picks.offered.length,
                count: picks.offeredCount,
              })
            : undefined
        }
      />
      {pooled &&
        (picks.ratio === null ? (
          <ObjektStrip
            items={listing.items.filter((item) => picks.offered.includes(item.tokenId))}
            captions
          />
        ) : (
          <PoolGrid
            items={listing.items}
            picked={new Set(picks.offered)}
            onToggle={picks.toggleOffered}
          />
        ))}
      {payment}
    </section>
  );
}

/**
 * The claimer's side: one panel per want row, filled from the claimer's pinned account, then the
 * claimer's payment.
 * What can't be traded (`unusable`) is marked on the slots for both; the poster's picker also greys
 * it, while the claimer's reads their own objekts' states with reasons.
 */
function RowsSide({
  claimer,
  poster,
  rows,
  picks,
  unusable,
  payment,
}: {
  claimer: CounterContext["claimer"];
  poster: boolean;
  rows: PickerRow[];
  picks: Picks;
  unusable: ReadonlySet<number>;
  payment: ReactNode;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-3.5">
      <SideHeading
        tone={poster ? "want" : "have"}
        title={
          picks.parts.to === "pay"
            ? poster
              ? m.listing_detail_you_get_payment()
              : m.listing_detail_you_pay()
            : (poster ? m.listing_detail_you_get : m.listing_detail_you_give_total)({
                count: picks.giveTotal,
              })
        }
      />
      <WantRows
        rows={rows}
        picks={picks}
        address={claimer.address}
        sides={poster ? null : claimer.option.rows}
        unusable={unusable}
      />
      {payment}
    </section>
  );
}

/**
 * What the counter changes against the offer: the objekts it swaps across both sides, how many
 * units it takes and its amount per unit.
 */
function ChangeSummary({
  diff,
  name,
  currency,
}: {
  diff: CounterDiff;
  name: (tokenId: number) => string;
  currency: string | null;
}) {
  const { added, removed, units, amount } = describeCounterDiff(diff, name, currency);
  const lines = [
    added !== "" && removed !== ""
      ? m.trade_page_counter_swapped({ removed, added })
      : added !== ""
        ? m.trade_page_counter_added({ added })
        : removed !== ""
          ? m.trade_page_counter_removed({ removed })
          : [],
    units === null ? [] : m.trade_page_counter_units(units),
    amount === null ? [] : m.trade_page_counter_amount(amount),
  ].flat();

  return (
    <ul className="flex flex-col gap-0.5 text-sm wrap-anywhere text-muted-foreground">
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}
