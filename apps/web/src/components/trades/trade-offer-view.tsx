import { partyName } from "@/lib/client/trade-listings";
import { acceptPayment } from "@/lib/client/trades";
import type { TradeSide } from "@apollo/database/web/types";
import { otherSide, transition } from "@apollo/trades/lifecycle";
import { useState } from "react";
import CounterOfferSheet from "./counter-offer-sheet";
import ListingCounterSheet from "./listing-counter-sheet";
import OfferActionDialog from "./offer-action-dialog";
import {
  CounterLink,
  OfferActions,
  type OfferButton,
  OfferStrip,
  type OfferTrade,
} from "./offer-view";
import TradeLayout from "./trade-layout";

/**
 * An offer as one of its parties sees it before it's accepted. The side
 * that didn't propose it can decline, counter or accept it and its
 * proposer can withdraw it, each only where the server would allow it, in
 * the phone bar below tablet width. Once it ended there, a countered
 * offer's phone bar leads to the counter.
 */
export default function TradeOfferView({ trade, side }: { trade: OfferTrade; side: TradeSide }) {
  const [dialog, setDialog] = useState<OfferButton | null>(null);
  const actions = (["decline", "counter", "accept", "withdraw"] satisfies OfferButton[]).filter(
    (type) => transition(trade.state, { type, by: side }).ok,
  );

  return (
    <>
      <TradeLayout
        trade={trade}
        side={side}
        strip={
          trade.state.status === "pending" && (
            <OfferStrip trade={trade} side={side}>
              {actions.length > 0 && (
                <div className="flex flex-wrap gap-2 max-md:hidden">
                  <OfferActions actions={actions} onOpen={setDialog} />
                </div>
              )}
            </OfferStrip>
          )
        }
        bar={
          actions.length > 0
            ? {
                rows: 1,
                children: (
                  <div className="flex flex-1 gap-2">
                    <OfferActions actions={actions} onOpen={setDialog} className="h-11 flex-1" />
                  </div>
                ),
              }
            : trade.counter === null
              ? undefined
              : {
                  rows: 1,
                  children: <CounterLink counterId={trade.counter.id} className="h-11 flex-1" />,
                }
        }
      />
      {/* an offer on a listing is countered against the listing, a direct one from Trade Matches */}
      {actions.includes("counter") &&
        (trade.listingId === null ? (
          <CounterOfferSheet
            trade={trade}
            open={dialog === "counter"}
            onOpenChange={(open) => setDialog(open ? "counter" : null)}
          />
        ) : (
          <ListingCounterSheet
            tradeId={trade.id}
            name={partyName(trade.parties[otherSide(side)])}
            counter={trade.parent !== null}
            account={partyName(trade.parties[side])}
            open={dialog === "counter"}
            onOpenChange={(open) => setDialog(open ? "counter" : null)}
          />
        ))}
      {actions
        .filter((action) => action !== "counter")
        .map((action) => (
          <OfferActionDialog
            key={action}
            tradeId={trade.id}
            items={trade.items}
            action={action}
            name={partyName(trade.parties[otherSide(side)])}
            listingId={trade.listingId}
            payment={acceptPayment(trade.parts[side], trade.parts[otherSide(side)])}
            kind={
              trade.parent === null
                ? "offer"
                : trade.listingId !== null && trade.proposedBy === "from"
                  ? "poster_counter"
                  : "counter"
            }
            open={dialog === action}
            onOpenChange={(open) => setDialog(open ? action : null)}
          />
        ))}
    </>
  );
}
