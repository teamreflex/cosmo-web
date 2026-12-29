import { m } from "@/i18n/messages";
import type { MarketItem } from "@/lib/universal/market";
import { Objekt } from "@/lib/universal/objekt-conversion";
import { memo, useMemo, useState } from "react";
import { ObjektCount, ObjektSidebar } from "../objekt/common";
import ExpandableObjekt from "../objekt/objekt-expandable";
import PriceDisplay from "../objekt/price-display";
import PriceOverlay from "../objekt/price-overlay";
import ListingsDialog from "./listings-dialog";

type Props = {
  item: MarketItem;
  id: string;
  priority: boolean;
};

/**
 * One collection on the market: its floor along the bottom and its listing
 * count in the corner. The card opens the collection's listings.
 */
export const MarketGridItem = memo(function MarketGridItem({ item, priority }: Props) {
  const collection = useMemo(() => Objekt.fromIndexer(item), [item]);
  const [open, setOpen] = useState(false);

  return (
    <>
      <ExpandableObjekt collection={collection} priority={priority} onClick={() => setOpen(true)}>
        <ObjektSidebar collection={collection} />
        <ObjektCount
          count={item.listingCount}
          className="absolute top-1 left-1 sm:top-2 sm:left-2"
        />
        <PriceOverlay
          collection={collection}
          label={m.market_from()}
          price={<PriceDisplay usd={item.floorUsd} />}
        />
      </ExpandableObjekt>

      <ListingsDialog collection={collection} open={open} onOpenChange={setOpen} />
    </>
  );
});
