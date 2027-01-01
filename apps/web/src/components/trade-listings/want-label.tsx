import { m } from "@/i18n/messages";
import {
  askingPriceText,
  choiceStandingText,
  formatAmount,
  joinOptions,
  objektName,
  optionTitle,
  optionTitles,
  paymentMethodsText,
  wantKindsSummary,
  wantLabel,
  wantProgressText,
} from "@/lib/client/trade-listings";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import {
  type ListingFeedWant,
  type ListingOption,
  wantMet,
  type WantsHeading,
} from "@/lib/universal/trade-listings";
import { cn } from "@/lib/utils";
import type { ObjektVersion } from "@apollo/cosmo/reprints";
import { totalWanted } from "@apollo/trades/composer";
import type { ListingPayment } from "@apollo/trades/payment";
import type { ObjektAttributes } from "@apollo/trades/range";
import { type ComponentProps, Fragment, type ReactNode } from "react";
import { ObjektCount, ObjektSidebar } from "../objekt/common";
import ExpandableObjekt from "../objekt/objekt-expandable";
import { Badge } from "../ui/badge";
import { RangeBadges } from "./range-want";
import SideHeading from "./side-heading";
import { VersionBadge, VersionTag } from "./want-version";

type Props = {
  want: ListingFeedWant;
};

/**
 * A want row's count and what it asks for, as the listing page heads an
 * exact row ("1× Atom01 KimLip 207A") or an "any of" row ("2× Any of 4
 * collections"), with the version an exact row takes unless that's either.
 * It flows as one line of text, so a long label wraps after the count
 * instead of leaving the count alone.
 */
export default function WantLabel({ want }: Props) {
  return (
    <span className="min-w-0 leading-relaxed break-words">
      <WantCount count={want.count} />
      <span dir="auto" className="font-semibold">
        {wantLabel(want)}
      </span>{" "}
      {want.kind !== "choice" && <VersionBadge version={want.version} />}
    </span>
  );
}

/**
 * A listing's payment behind its badge, in its own currency: what one
 * trade pays (one unit's, on a buy listing), or with `units` what this many
 * units pay in all, and whether it takes offers unless it is being
 * accepted or its listing is `closed`, over the methods it may arrive by.
 * A payment with no asking price reads as askingPriceText() words it.
 */
export function PaymentLabel({
  payment,
  units = 1,
  perUnit = false,
  accepting = false,
  closed = false,
}: {
  payment: ListingPayment;
  units?: number;
  /** a buy listing's price, which is for each unit rather than each trade */
  perUnit?: boolean;
  /** the price a trade being accepted pays, so whether the listing takes offers doesn't show */
  accepting?: boolean;
  /** the listing takes no more offers */
  closed?: boolean;
}) {
  return (
    <span className="flex min-w-0 flex-col gap-1 leading-relaxed">
      <span>
        <Badge variant="outline" className="me-2 align-middle">
          {m.listing_detail_kind_payment()}
        </Badge>
        {payment.amount === null ? (
          <span className="font-semibold">{askingPriceText(payment, closed)}</span>
        ) : (
          <>
            <span className="font-semibold tabular-nums">
              {formatAmount(payment.amount * units, payment.currency)}
            </span>
            <span className="ms-1.5 text-muted-foreground">
              {units === 1
                ? perUnit
                  ? m.listing_payment_each_unit()
                  : m.listing_detail_payment_each()
                : m.listing_detail_payment_units({
                    amount: formatAmount(payment.amount, payment.currency),
                    count: units,
                  })}
              {payment.mode === "price_or_offer" &&
                !accepting &&
                !closed &&
                ` · ${m.listing_payment_open_to_offers_tag()}`}
            </span>
          </>
        )}
      </span>
      <span className="text-xs text-muted-foreground">
        {(payment.side === "to"
          ? m.listing_detail_payment_methods
          : m.listing_detail_payment_methods_pays)({
          methods: paymentMethodsText(payment.methods),
        })}
      </span>
    </span>
  );
}

// a listing's payment (PaymentLabel()) in its own box among the want and offer groups
export function PaymentBox({
  className,
  ...label
}: ComponentProps<typeof PaymentLabel> & { className?: string }) {
  return (
    <div className={cn("panel px-4 py-3 text-sm", className)}>
      <PaymentLabel {...label} />
    </div>
  );
}

function WantCount({ count }: { count: number }) {
  return (
    <span className="me-2 font-mono font-bold text-amber-700 tabular-nums dark:text-amber-500">
      {count}×
    </span>
  );
}

/**
 * Every row the listing asks for, for viewers who aren't picking from their
 * own objekts: "Looking for" in the want colour, or "You're looking for"
 * for the poster. The heading counts one trade's worth, and the summary
 * sums the rows up unless the page says otherwise. A listing with several
 * options heads how many it has over each option in its own box, an "or"
 * between them, since the claimer gives one. Any note the page adds goes
 * under them. A `closed` listing's payments read as it took no more offers.
 */
export function WantList({
  options,
  heading = "looking_for",
  summary,
  closed = false,
  children,
}: {
  options: ListingOption<ListingFeedWant>[];
  heading?: WantsHeading;
  summary?: string;
  closed?: boolean;
  children?: ReactNode;
}) {
  const [only, ...others] = options;
  const title =
    heading === "you_look_for" ? m.listing_detail_you_look_for : m.listing_detail_looking_for;
  if (only !== undefined && others.length === 0) {
    const paid = only.payment?.side === "to" ? only.payment : null;
    return (
      <section className="flex min-w-0 flex-col gap-4">
        <SideHeading
          tone="want"
          title={title({
            // a sale asks for its price alone
            count:
              only.wants.length === 0 && paid !== null
                ? askingPriceText(paid, closed)
                : totalWanted(only.wants),
          })}
          summary={summary ?? wantKindsSummary(only.wants, only.payment)}
        />
        <WantRows wants={only.wants} payment={paid} closed={closed} />
        {children}
      </section>
    );
  }
  return (
    <section className="flex min-w-0 flex-col gap-4">
      <SideHeading
        tone="want"
        title={title({
          count: m.listing_options_count({ count: options.length }),
        })}
        summary={summary ?? joinOptions(optionTitles(options, closed))}
      />
      {options.map((option, index) => (
        <Fragment key={index}>
          {index > 0 && <OrDivider />}
          <div className="flex min-w-0 flex-col gap-3 panel-inset p-3">
            <OptionHeading number={index + 1} option={option} closed={closed} />
            <WantRows
              wants={option.wants}
              payment={option.payment?.side === "to" ? option.payment : null}
              closed={closed}
            />
          </div>
        </Fragment>
      ))}
      {children}
    </section>
  );
}

/**
 * An option's name and what it asks for, "Option 2 · $3.00", over its
 * rows.
 */
function OptionHeading({
  number,
  option,
  closed,
}: {
  number: number;
  option: ListingOption<ListingFeedWant>;
  closed: boolean;
}) {
  return (
    <span className="text-xxs font-medium tracking-widest text-muted-foreground uppercase">
      {`${m.listing_option_label({ number })} · ${optionTitle(option, closed)}`}
    </span>
  );
}

/**
 * The rule between two options, with "or" on it: the claimer gives one.
 */
export function OrDivider() {
  return (
    <div className="flex items-center gap-3" role="separator">
      <span className="h-px flex-1 bg-border" />
      <span className="text-xxs font-bold tracking-widest text-amber-700 uppercase dark:text-amber-500">
        {m.listing_option_or()}
      </span>
      <span className="h-px flex-1 bg-border" />
    </div>
  );
}

/**
 * One option's rows: ranges and the payment the claimer sends as rows in a
 * panel, and exact and "any of" rows below them as objekt cards, an "any
 * of" row's under its count. On a listing that closes once it has
 * everything it asks for, each says how far it has got
 * (wantProgressText()), and what the poster has is dimmed.
 */
function WantRows({
  wants,
  payment,
  closed,
}: {
  wants: ListingFeedWant[];
  payment: ListingPayment | null;
  closed: boolean;
}) {
  const ranges = wants.flatMap((want) => (want.kind === "range" ? [want] : []));
  const exact = wants.flatMap((want) => (want.kind === "exact" ? [want] : []));
  const choices = wants.flatMap((want) => (want.kind === "choice" ? [want] : []));

  return (
    <>
      {ranges.length > 0 && (
        <ul className="flex flex-col divide-y panel text-sm">
          {ranges.map((want, index) => (
            <li key={index} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3">
              <div className={cn("min-w-0 flex-1", wantMet(want) && "opacity-40")}>
                <RangeBadges count={want.count} ranges={want.ranges} version={want.version} />
              </div>
              <WantProgress want={want} closed={closed} />
            </li>
          ))}
        </ul>
      )}
      {exact.length > 0 && (
        <CardGrid>
          {exact.map((want, index) => (
            <li key={index} className="flex min-w-0 flex-col gap-2">
              <CollectionCard
                collection={want.collection}
                attributes={want.objekt}
                count={want.count}
                version={want.version}
                dimmed={wantMet(want)}
              />
              <WantProgress want={want} closed={closed} />
            </li>
          ))}
        </CardGrid>
      )}
      {choices.map((want, index) => (
        <div key={index} className="flex min-w-0 flex-col gap-2.5">
          <span className="text-sm">
            <WantCount count={want.count} />
            <span className="font-semibold">{wantLabel(want)}</span>
            <WantProgress want={want} closed={closed} className="ms-2" />
          </span>
          <CardGrid>
            {want.options.map((option) => (
              <li key={option.slug} className="flex min-w-0 flex-col gap-2">
                <CollectionCard
                  collection={option.collection}
                  attributes={option}
                  version={option.version}
                  dimmed={option.given === "received" || wantMet(want)}
                />
                <Standing open={option.given === null}>
                  {choiceStandingText(want, option.given, closed)}
                </Standing>
              </li>
            ))}
          </CardGrid>
        </div>
      ))}
      {/* the payment comes last, as the composer keeps it */}
      {payment !== null && <PaymentBox payment={payment} closed={closed} />}
    </>
  );
}

/**
 * How far a want row has got (wantProgressText()), amber while the poster still needs some.
 */
function WantProgress({
  want,
  closed,
  className,
}: {
  want: ListingFeedWant;
  closed: boolean;
  className?: string;
}) {
  return (
    <Standing open={!closed && !wantMet(want)} className={className}>
      {wantProgressText(want, closed)}
    </Standing>
  );
}

// where a want stands, amber while it is `open`, or nothing without a line to say
function Standing({
  open,
  className,
  children,
}: {
  open: boolean;
  className?: string;
  children: string | null;
}) {
  return (
    children !== null && (
      <span
        className={cn(
          "text-xs tabular-nums",
          open ? "font-medium text-amber-700 dark:text-amber-500" : "text-muted-foreground",
          className,
        )}
      >
        {children}
      </span>
    )
  );
}

function CardGrid({ children }: { children: ReactNode }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,180px)] sm:gap-4">
      {children}
    </ul>
  );
}

/**
 * A collection a row asks for as an objekt card, which looks like a reprint
 * when the row takes only those, or wears the struck out tag when it takes
 * only originals, and says so in words under the name. An exact row's count
 * is on the card when it asks for more than one and beside those words; an
 * "any of" row says its count once, over its cards.
 */
function CollectionCard({
  collection,
  attributes,
  count,
  version,
  dimmed,
}: {
  collection: Objekt.Collection | null;
  attributes: ObjektAttributes;
  count?: number;
  version: ObjektVersion | null;
  /** the poster has it already */
  dimmed: boolean;
}) {
  return (
    <>
      <div className={cn(dimmed && "opacity-40")}>
        {collection === null ? (
          <div className="@container">
            <div className="aspect-photocard rounded-photocard bg-muted" />
          </div>
        ) : (
          <ExpandableObjekt collection={collection} isReprint={version === "reprint"}>
            <ObjektSidebar collection={collection} />
            {version !== null && (
              <VersionTag version={version} className="absolute top-[3cqi] left-[3cqi] w-[12cqi]" />
            )}
            {count !== undefined && (
              <ObjektCount count={count} className="absolute bottom-[3cqi] left-[3cqi]" />
            )}
          </ExpandableObjekt>
        )}
      </div>
      <span className="flex min-w-0 flex-col gap-0.5 text-sm">
        <span dir="auto" className="font-semibold break-words">
          {objektName(collection, attributes)}
        </span>
        {(count !== undefined || version !== null) && (
          <span className="flex flex-wrap items-center gap-2">
            {count !== undefined && (
              <span className="font-mono text-xs text-muted-foreground tabular-nums">×{count}</span>
            )}
            <VersionBadge version={version} />
          </span>
        )}
      </span>
    </>
  );
}
