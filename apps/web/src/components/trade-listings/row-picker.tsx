import { m } from "@/i18n/messages";
import { listingPick, wantMatch, wantScope } from "@/lib/client/trade-listings";
import { rangeFilterObjektsQuery } from "@/lib/queries/objekt-queries";
import type {
  ListingFeedWant,
  ListingPick,
} from "@/lib/universal/trade-listings";
import type { ReactNode } from "react";
import ResponsiveSheet from "../responsive-sheet";
import TradePicker from "./trade-picker";

type Props = {
  /** the address whose collection the picker lists: the viewer's own, or a claimer's */
  address: string;
  /**
   * A claimer's objekts that can't be traded now, for a poster countering their offer, which
   * makes the collection theirs: what the viewer gets rather than gives.
   */
  unusable?: ReadonlySet<number>;
  /** the want row as the page heads it */
  label: ReactNode;
  want: ListingFeedWant;
  count: number;
  /** the row's picks */
  picked: readonly ListingPick[];
  /** copies picked for the other rows, which this one can't take */
  elsewhere: ReadonlySet<number>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onToggle: (pick: ListingPick) => void;
};

/**
 * A collection held to one want row, to pick what fills it, in the same
 * sheet and picker the composer offers from: the viewer's own, or the
 * claimer's when a poster counters their offer.
 */
export default function RowPicker({
  address,
  unusable,
  label,
  want,
  count,
  picked,
  elsewhere,
  open,
  onOpenChange,
  onToggle,
}: Props) {
  return (
    <ResponsiveSheet
      title={
        unusable === undefined
          ? m.listing_detail_picker_title()
          : m.listing_detail_picker_title_theirs()
      }
      open={open}
      onOpenChange={onOpenChange}
    >
      <TradePicker
        address={address}
        unusable={unusable}
        heading={<div className="min-w-0 text-sm">{label}</div>}
        scope={wantScope(want)}
        collectionQuery={(filters) =>
          rangeFilterObjektsQuery(address, filters, wantMatch(want))
        }
        picked={new Set(picked.map((pick) => pick.tokenId))}
        full={picked.length >= count}
        elsewhere={elsewhere}
        pickedLabel={null}
        onToggle={(objekt) => onToggle(listingPick(objekt))}
        onDone={() => onOpenChange(false)}
      />
    </ResponsiveSheet>
  );
}
