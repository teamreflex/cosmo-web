import { useHasPermission } from "@/hooks/use-has-permission";
import { m } from "@/i18n/messages";
import type { TradeView as Trade, TradeViewer } from "@/lib/universal/trades";
import { cn } from "@/lib/utils";
import { transition } from "@apollo/trades/lifecycle";
import { IconEye, IconX } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Alert, AlertAction, AlertTitle } from "../ui/alert";
import { Button, buttonVariants } from "../ui/button";
import { OfferStrip } from "./offer-view";
import StaffCancelTradeDialog from "./staff-cancel-trade-dialog";
import TradeLayout from "./trade-layout";

/**
 * The page as staff read it: both parties named, in the third person. A
 * pending offer says what was offered and until when. Staff who may cancel
 * any trade can cancel an accepted or disputed one from the banner; staff
 * who are a party get the party's page instead.
 */
export default function TradeStaffView({
  trade,
  report,
  chatReportId,
}: {
  trade: Trade;
  report: Extract<TradeViewer, { kind: "staff" }>["report"];
  chatReportId: string | null;
}) {
  const hasPermission = useHasPermission();
  const [cancelOpen, setCancelOpen] = useState(false);
  const canCancel = hasPermission({ trade: ["cancel"] });
  const cancellable = canCancel && transition(trade.state, { type: "staff_cancel" }).ok;
  // once the trade can't be cancelled, the dialog closes for good
  if (cancelOpen && !cancellable) setCancelOpen(false);

  return (
    <>
      <TradeLayout
        trade={trade}
        side={null}
        chatReportId={chatReportId ?? undefined}
        banner={
          <Alert variant="destructive" role="status">
            <IconEye />
            <AlertTitle>{m.trade_page_staff_title()}</AlertTitle>
            {(report !== null || cancellable) && (
              <AlertAction>
                {report !== null && (
                  <Link
                    to="/admin/reports"
                    search={{ status: report.status, report: report.id }}
                    className={cn(
                      buttonVariants({ variant: "outline", size: "sm" }),
                      "no-underline!",
                    )}
                  >
                    {m.trade_page_staff_back()}
                  </Link>
                )}
                {cancellable && (
                  <Button variant="destructive" size="sm" onClick={() => setCancelOpen(true)}>
                    <IconX />
                    {m.admin_dispute_cancel()}
                  </Button>
                )}
              </AlertAction>
            )}
          </Alert>
        }
        strip={
          trade.stage === "offer" &&
          trade.state.status === "pending" && <OfferStrip trade={trade} side={null} />
        }
      />
      {canCancel && (
        <StaffCancelTradeDialog
          tradeId={trade.id}
          listingId={trade.listingId}
          reportId={report?.id ?? null}
          open={cancelOpen}
          onOpenChange={setCancelOpen}
        />
      )}
    </>
  );
}
