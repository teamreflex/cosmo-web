import type { PickerRow, Picks } from "@/hooks/use-listing-picks";
import { m } from "@/i18n/messages";
import { formatAmount, formatCount, objektName, pickShown } from "@/lib/client/trade-listings";
import type { Objekt } from "@/lib/universal/objekt-conversion";
import {
  type CandidateOption,
  type CandidateRow,
  type ListingFeedWant,
  type ListingPick,
  openChoices,
} from "@/lib/universal/trade-listings";
import { cn } from "@/lib/utils";
import type { ObjektVersion } from "@apollo/cosmo/reprints";
import { takesEachOnce } from "@apollo/trades/allocate";
import type { ListingAcceptance, TradeParts } from "@apollo/trades/lifecycle";
import type { ListingPayment } from "@apollo/trades/payment";
import { IconCircleCheck, IconPlus, IconX } from "@tabler/icons-react";
import { Fragment, type ReactNode, useState } from "react";
import { ObjektCardFace, ObjektSidebar } from "../objekt/common";
import ExpandableObjekt from "../objekt/objekt-expandable";
import { RemovableTile, TileCaption } from "./composer-offered";
import { RangeBadges } from "./range-want";
import RowPicker from "./row-picker";
import SideHeading from "./side-heading";
import WantLabel, { PaymentBox } from "./want-label";
import { VersionTag } from "./want-version";

type Props = {
  /** what the viewer holds for the option they give */
  viewer: CandidateOption;
  /** the viewer's account they give from, whose collection the row pickers list */
  address: string;
  rows: PickerRow[];
  picks: Picks;
  /** the payment the viewer sends for each unit, if any */
  payment: ListingPayment | null;
  /** the poster as the page names them */
  poster: string;
};

/**
 * What the viewer would give, one panel of slots per want row at the
 * claim's size, which the viewer fills from their own collection. Removing a
 * pick empties its slot, and an empty slot opens the viewer's collection
 * held to that row, then the payment the viewer sends for the units they
 * take, which they pay outside Apollo. Accept, or Send offer, lives in the
 * page header, which says whether the picks fit.
 */
export default function AllocationPicker({ viewer, address, rows, picks, payment, poster }: Props) {
  return (
    <section className="flex min-w-0 flex-col gap-3">
      {picks.parts.to === "pay" && payment !== null ? (
        <SideHeading
          tone="have"
          title={m.listing_detail_you_pay()}
          // with no asking price, the payment card below says it takes an offer
          summary={
            payment.amount === null
              ? undefined
              : m.listing_detail_units_pay({
                  amount: formatAmount(payment.amount * picks.units, payment.currency),
                })
          }
        />
      ) : (
        <SideHeading
          tone="have"
          title={m.listing_detail_you_give_total({ count: picks.giveTotal })}
          summary={m.listing_detail_you_give_summary()}
        />
      )}

      <WantRows rows={rows} picks={picks} address={address} sides={viewer.rows} />

      {payment !== null && (
        <PaymentBox
          payment={payment}
          units={picks.units}
          className="border-teal-500/30 bg-transparent"
        />
      )}

      <PickerFooter acceptance={picks.acceptance} poster={poster} parts={picks.parts} />
    </section>
  );
}

/**
 * What accepting does when both sides send objekts, with a payment beside
 * them or not. On a listing that takes offers, what sending one does. Open
 * to offers, the two buttons say the viewer can do either, so it reads as
 * accepting. A listing where one side only pays has no line: the cards
 * above already say who sends and who pays.
 */
function PickerFooter({
  acceptance,
  poster,
  parts,
}: {
  acceptance: ListingAcceptance;
  poster: string;
  parts: TradeParts;
}) {
  if (parts.from === "pay" || parts.to === "pay") return null;
  return (
    <p className="text-xs leading-relaxed text-muted-foreground">
      {acceptance === "offer"
        ? parts.from === "send" && parts.to === "send"
          ? m.listing_detail_offer_footer({ poster })
          : m.listing_detail_offer_footer_with_payment({ poster })
        : m.listing_detail_accept_footer()}
    </p>
  );
}

/**
 * A panel of slots and its picker per want row, filled from the collection at `address`: the
 * viewer's own, with what they hold for each row (`sides`), or another party's (`sides` null),
 * whose picker greys the `unusable` objekts that the slots mark for either.
 */
export function WantRows({
  rows,
  picks,
  address,
  sides,
  unusable,
}: {
  rows: PickerRow[];
  picks: Picks;
  address: string;
  sides: readonly CandidateRow[] | null;
  unusable?: ReadonlySet<number>;
}) {
  // the slot whose picker is open, kept as it closes so the sheet doesn't change under its animation
  const [picking, setPicking] = useState<{ row: number; slug: string | null; open: boolean }>();
  const { picked } = picks;

  return rows.map((row, index) => {
    const rowPicks = picked[index] ?? [];
    const count = picks.wants[index]?.count ?? 0;
    const slot = picking?.row === index ? picking : undefined;
    const shown = slotWant(row.want, slot?.slug ?? null);
    return (
      <Fragment key={index}>
        <WantRow
          row={row}
          count={count}
          side={sides?.[index] ?? null}
          picked={rowPicks}
          unusable={unusable}
          onPick={(slug) => setPicking({ row: index, slug, open: true })}
          onRemove={(pick) => picks.toggle(index, pick)}
        />
        <RowPicker
          address={address}
          unusable={sides === null ? unusable : undefined}
          label={<RowLabel want={shown} count={count} />}
          want={shown}
          count={count}
          picked={rowPicks}
          elsewhere={
            new Set(
              picked.flatMap((other, otherIndex) =>
                otherIndex === index ? [] : other.map((pick) => pick.tokenId),
              ),
            )
          }
          open={slot?.open ?? false}
          onOpenChange={(open) => setPicking((current) => current && { ...current, open })}
          onToggle={(pick) => picks.toggle(index, pick)}
        />
      </Fragment>
    );
  });
}

// a slot, as wide as the composer's offered objekts
const slotClass = "@container flex w-[84px] flex-col gap-1.5 md:w-30";
// the wanted version's tag on a slot's card
const slotTagClass = "absolute top-[5cqi] left-[5cqi] w-[18cqi]";

// a want row as the picker heads it, at the claim's count, an "any of" row by the collections it still takes
function RowLabel({ want, count }: { want: ListingFeedWant; count: number }) {
  switch (want.kind) {
    case "range":
      return (
        <RangeBadges count={count} ranges={want.ranges} version={want.version} matches={false} />
      );
    case "choice":
      return <WantLabel want={{ ...want, count, options: openChoices(want) }} />;
    case "exact":
      return <WantLabel want={{ ...want, count }} />;
  }
}

/**
 * What a slot's picker lists: an "any of" row's one collection the slot
 * shows, by slug, in the version the row takes of it, or the whole of any
 * other row.
 */
function slotWant(want: ListingFeedWant, slug: string | null): ListingFeedWant {
  const option =
    want.kind === "choice" ? want.options.find((each) => each.slug === slug) : undefined;
  if (option === undefined) return want;
  const { collection, version, given: _given, ...objekt } = option;
  return { ...want, kind: "exact", objekt, version, collection };
}

function RowFrame({
  header,
  footer,
  children,
}: {
  header: ReactNode;
  footer: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col overflow-clip rounded-lg border border-teal-500/30">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b border-border px-4 py-3 text-sm">
        {header}
      </div>
      <ul className="flex flex-wrap items-start gap-3 px-4 py-3">{children}</ul>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground">
        {footer}
      </div>
    </div>
  );
}

type WantRowProps = {
  row: PickerRow;
  // how many the row asks for at the claim's size
  count: number;
  // what the viewer holds for the row, or null when they pick from someone else's collection
  side: CandidateRow | null;
  picked: ListingPick[];
  // picks from someone else's collection that can't be traded now, shown without a reason
  unusable?: ReadonlySet<number>;
  // opens the picker, on one collection of an "any of" row by its slug
  onPick: (slug: string | null) => void;
  onRemove: (pick: ListingPick) => void;
};

/**
 * A want row's slots: its picks, then a slot that opens the picker for each
 * copy still to pick, then a dashed one for each the viewer is short. An
 * "any of" row shows each of its collections instead while it has copies to
 * pick: first the ones the viewer can pick from, each opening the picker on
 * that collection, then the rest greyed out, without the ones a row that
 * takes each once has. Only the viewer's own
 * collection says how much of it they hold.
 */
function WantRow({ row, count, side, picked, unusable, onPick, onRemove }: WantRowProps) {
  const owned = side?.owned ?? 0;
  const missing = side?.missing ?? 0;
  const short = Math.min(missing, count - picked.length);
  const open = count - picked.length - short;
  // the one objekt an exact row's empty slots show
  const named = row.want.kind === "exact" ? row.want : null;

  return (
    <RowFrame
      header={
        <>
          <RowLabel want={row.want} count={count} />
          {side !== null && (
            <span
              className={cn(
                "flex items-center gap-1.5 text-xs md:ml-auto",
                missing > 0 ? "font-medium text-amber-700 dark:text-amber-400" : "text-success",
              )}
            >
              {missing === 0 && <IconCircleCheck className="size-3.5" />}
              {row.want.kind === "exact"
                ? m.listing_detail_owned_exact({ count: formatCount(owned) })
                : m.listing_detail_owned_range({
                    count: owned,
                    formatted: formatCount(owned),
                  })}
              {missing > 0 && ` · ${m.listing_detail_short({ count: missing })}`}
            </span>
          )}
        </>
      }
      footer={
        <>
          {count > 1 && takesEachOnce(row.trade) && (
            <span>{m.listing_composer_choice_help_each()}</span>
          )}
          <span className="ml-auto tabular-nums">
            {m.listing_detail_picked({ picked: picked.length, count })}
          </span>
        </>
      }
    >
      {picked.map((pick) => {
        const shown = pickShown(pick);
        return (
          <li key={pick.tokenId} className={slotClass}>
            <RemovableTile
              shown={shown}
              blocked={
                unusable?.has(pick.tokenId) === true ? m.list_matches_card_unavailable() : null
              }
              onRemove={() => onRemove(pick)}
            />
            <TileCaption shown={shown} />
          </li>
        );
      })}
      {row.want.kind === "choice" ? (
        open + short > 0 && (
          <ChoiceSlots
            options={openChoices(row.want).filter(
              ({ slug }) =>
                !takesEachOnce(row.trade) || !picked.some((pick) => pick.attributes.slug === slug),
            )}
            // someone else's collection doesn't say what it holds
            canPick={(slug) => open > 0 && (side === null || side.held.includes(slug))}
            onPick={onPick}
          />
        )
      ) : (
        <>
          {Array.from({ length: open }, (_, slot) => (
            <li key={`open-${slot}`} className={slotClass}>
              <PickSlot
                collection={named?.collection ?? null}
                version={named?.version ?? null}
                onPick={() => onPick(null)}
              />
            </li>
          ))}
          {Array.from({ length: short }, (_, slot) => (
            <li key={`short-${slot}`} className={slotClass}>
              <MissingCard
                collection={named?.collection ?? null}
                version={named?.version ?? null}
              />
            </li>
          ))}
        </>
      )}
    </RowFrame>
  );
}

// an "any of" row's collections, the ones to pick from before the greyed out rest
function ChoiceSlots({
  options,
  canPick,
  onPick,
}: {
  options: Extract<ListingFeedWant, { kind: "choice" }>["options"];
  canPick: (slug: string) => boolean;
  onPick: (slug: string) => void;
}) {
  return options
    .toSorted((a, b) => Number(canPick(b.slug)) - Number(canPick(a.slug)))
    .map(({ slug, collection, version, ...attributes }) => (
      <li key={slug} className={slotClass}>
        {canPick(slug) ? (
          <PickSlot
            collection={collection}
            version={version}
            name={objektName(collection, { slug, ...attributes })}
            onPick={() => onPick(slug)}
          />
        ) : (
          <MissingCard collection={collection} version={version} />
        )}
      </li>
    ));
}

/**
 * A slot that opens the picker, dimming the wanted objekt, under its
 * version's tag, when the row names one.
 */
function PickSlot({
  collection,
  version,
  name,
  onPick,
}: {
  collection: Objekt.Collection | null;
  version: ObjektVersion | null;
  /** the wanted objekt, where a row has a slot for each of several */
  name?: string;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={name === undefined ? undefined : `${m.listing_detail_slot_pick()}: ${name}`}
      onClick={onPick}
      className={cn(
        "group relative flex aspect-photocard w-full flex-col items-center justify-center gap-1.5 overflow-hidden rounded-photocard border border-dashed border-foreground/20 p-2 text-center text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-cosmo",
        collection === null
          ? "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
          : "text-white",
      )}
    >
      {collection !== null && (
        <>
          <ObjektCardFace collection={collection} className="absolute inset-0" />
          <span className="absolute inset-0 bg-black/55 transition-colors group-hover:bg-black/35" />
          {version !== null && <VersionTag version={version} className={slotTagClass} />}
        </>
      )}
      <IconPlus className="relative size-4" />
      <span className="relative">{m.listing_detail_slot_pick()}</span>
    </button>
  );
}

/**
 * A wanted collection greyed out, which still opens its objekt dialog so
 * the viewer can look up what they don't own, under the tag of the version
 * the row takes, or a crossed-out slot for a range.
 */
function MissingCard({
  collection,
  version,
}: {
  collection: Objekt.Collection | null;
  version: ObjektVersion | null;
}) {
  return collection === null ? (
    <div className="flex aspect-photocard w-full flex-col items-center justify-center gap-1.5 rounded-photocard border border-dashed border-foreground/20 p-2 text-center text-xs font-medium text-muted-foreground">
      <IconX className="size-4" />
      {m.listing_detail_slot_short()}
    </div>
  ) : (
    <div className="relative">
      <div className="opacity-30 grayscale">
        <ExpandableObjekt collection={collection}>
          <ObjektSidebar collection={collection} />
        </ExpandableObjekt>
      </div>
      {version !== null && <VersionTag version={version} className={slotTagClass} />}
    </div>
  );
}
