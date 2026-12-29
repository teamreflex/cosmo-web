import type { TradeView as Trade, TradeViewer } from "@/lib/universal/trades";
import TradeOfferView from "./trade-offer-view";
import TradePartyView from "./trade-party-view";
import TradeStaffView from "./trade-staff-view";

type Props = {
  trade: Trade;
  viewer: TradeViewer;
};

/**
 * The trade page: the header, the steps, where the trade stands, every
 * transfer, and beside them who it's with and the chat, or for staff the
 * timeline under the transfers and only the chat beside them. Its parties
 * can act on it; staff read it. Until a direct offer is accepted its
 * parties answer the offer instead.
 */
export default function TradeView({ trade, viewer }: Props) {
  if (viewer.kind === "staff") {
    return (
      <TradeStaffView trade={trade} report={viewer.report} chatReportId={viewer.chatReportId} />
    );
  }
  return trade.stage === "offer" ? (
    <TradeOfferView trade={trade} side={viewer.side} />
  ) : (
    <TradePartyView trade={trade} side={viewer.side} />
  );
}
