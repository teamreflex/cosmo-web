import { Button } from "@/components/ui/button";
import { useHasPermission } from "@/hooks/use-has-permission";
import { m } from "@/i18n/messages";
import { formatError } from "@/lib/client/errors";
import { partyName } from "@/lib/client/trade-listings";
import { $staffRemindTradeParty } from "@/lib/functions/staff-trades";
import { adminReportsQueryFilter } from "@/lib/queries/reports";
import type {
  AdminReportDetail,
  ReportTargetTrade,
} from "@/lib/universal/reports";
import { type TradeSide, tradeSides } from "@apollo/database/web/types";
import { REMINDER_GAP_HOURS } from "@apollo/trades/timers";
import { IconLoader2 } from "@tabler/icons-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

type Props = {
  report: AdminReportDetail;
  trade: ReportTargetTrade;
};

/**
 * Reminds a party of a disputed trade that it is waiting on them, by a notification and an email,
 * and leaves the dispute open.
 * A party whose account is gone or banned gets no button, since they can't be told.
 * The reminder names this report, so it is refused if the trade has moved on since the detail
 * loaded.
 */
export default function RemindParties({ report, trade }: Props) {
  const hasPermission = useHasPermission();
  const queryClient = useQueryClient();
  const { view } = trade;

  const mutation = useMutation({
    mutationFn: (side: TradeSide) =>
      $staffRemindTradeParty({
        data: { tradeId: view.id, reportId: report.id, side },
      }),
    onSuccess: ({ mailable }, side) => {
      const name = partyName(view.parties[side]);
      toast.success(
        mailable
          ? m.admin_dispute_reminded({ name })
          : m.admin_dispute_reminded_no_email({ name }),
      );
    },
    onError: (error) => toast.error(formatError(error)),
    // a refusal means the trade or a party changed since the detail loaded
    onSettled: () => queryClient.invalidateQueries(adminReportsQueryFilter),
  });

  const sides = tradeSides.filter((side) => trade[side]?.banActive === false);
  if (!hasPermission({ trade: ["remind"] }) || sides.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-2 border-t bg-muted/40 px-4 py-3">
      <span className="text-xxs font-medium tracking-widest text-muted-foreground uppercase">
        {m.admin_dispute_remind()}
      </span>
      <div className="flex flex-wrap gap-2">
        {sides.map((side) => (
          <Button
            key={side}
            variant="outline"
            size="sm"
            className="max-md:h-10"
            onClick={() => mutation.mutate(side)}
            disabled={mutation.isPending}
          >
            <span>
              {m.admin_dispute_remind_party({
                name: partyName(view.parties[side]),
              })}
            </span>
            {mutation.isPending && mutation.variables === side && (
              <IconLoader2 className="animate-spin" />
            )}
          </Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {m.admin_dispute_remind_hint({ hours: REMINDER_GAP_HOURS })}
      </p>
    </div>
  );
}
