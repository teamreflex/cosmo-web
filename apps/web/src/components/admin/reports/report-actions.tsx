import StaffUserName from "@/components/admin/staff-user-name";
import { Button } from "@/components/ui/button";
import { Timestamp } from "@/components/ui/timestamp";
import { useHasPermission } from "@/hooks/use-has-permission";
import { m } from "@/i18n/messages";
import { formatError } from "@/lib/client/errors";
import { $dismissReport, $escalateReport, $resolveReport } from "@/lib/functions/reports";
import { currentAccountQuery } from "@/lib/queries/core";
import { adminReportsQueryFilter } from "@/lib/queries/reports";
import {
  type AdminReportDetail,
  banPermissions,
  type BanScope,
  banScopes,
  isReportOpen,
  reportedUsers,
  type ReportTargetUser,
} from "@/lib/universal/reports";
import { staffUserText } from "@/lib/universal/staff-users";
import { cn } from "@/lib/utils";
import { ParaglideMessage } from "@inlang/paraglide-js-react";
import { IconLoader2 } from "@tabler/icons-react";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import BanUserDialog from "./ban-user-dialog";
import DisputeActions from "./dispute-actions";
import RemindParties from "./remind-parties";

/**
 * The status actions in their on-screen order; the phone grid spans Escalate
 * across both columns, as moderators see it above Dismiss and Resolve.
 */
const statusActions = {
  escalate: {
    run: $escalateReport,
    label: m.admin_reports_escalate,
    done: m.admin_reports_escalated,
    variant: "outline",
    className: "max-md:col-span-2",
  },
  dismiss: {
    run: $dismissReport,
    label: m.admin_reports_dismiss,
    done: m.admin_reports_dismissed,
    variant: "ghost",
    className: "text-muted-foreground",
  },
  resolve: {
    run: $resolveReport,
    label: m.admin_reports_resolve,
    done: m.admin_reports_resolved,
    variant: "default",
    className: "md:ml-auto",
  },
} as const;

type StatusAction = keyof typeof statusActions;

type Props = {
  report: AdminReportDetail;
};

/**
 * What the viewer's role can do with a report. Admins ban, whether or not the report is still open;
 * moderators, who can't, escalate an open one to the admins instead.
 * A dispute still under its trade is settled through the trade, never resolved or dismissed as a
 * report.
 */
export default function ReportActions({ report }: Props) {
  return (
    <>
      <Settlement report={report} />
      <ActionBar report={report} />
    </>
  );
}

/**
 * The controls that settle a dispute still under its trade, or who closed the report and when.
 */
function Settlement({ report }: Props) {
  switch (report.status) {
    case "open":
    case "escalated": {
      const { target } = report;
      return (
        target.type === "trade" &&
        target.trade?.current === true &&
        target.trade.view.state.status === "disputed" && (
          <>
            <RemindParties report={report} trade={target.trade} />
            <DisputeActions report={report} trade={target.trade} />
          </>
        )
      );
    }
    case "resolved":
    case "dismissed": {
      const { resolver, target } = report;
      // a dispute its parties settled by agreeing to cancel has no resolver
      const state = target.type === "trade" ? target.trade?.view.state : undefined;
      if (resolver === null && state?.status === "cancelled" && state.cancelledBy === "both") {
        return (
          <div className="border-t bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
            {m.admin_reports_resolved_by_parties()}
            {" · "}
            <Timestamp date={report.resolvedAt} relative="long" />
          </div>
        );
      }
      return (
        <div className="border-t bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
          <ParaglideMessage
            message={
              report.status === "resolved"
                ? m.admin_reports_resolved_by
                : m.admin_reports_dismissed_by
            }
            inputs={{
              name: resolver === null ? m.admin_reports_deleted_user() : staffUserText(resolver),
            }}
            markup={{
              user: ({ children }) =>
                resolver === null ? (
                  children
                ) : (
                  <StaffUserName user={resolver} className="font-medium text-foreground" />
                ),
            }}
          />
          {" · "}
          <Timestamp date={report.resolvedAt} relative="long" />
        </div>
      );
    }
  }
}

function ActionBar({ report }: Props) {
  const hasPermission = useHasPermission();
  const queryClient = useQueryClient();
  const { data: account } = useSuspenseQuery(currentAccountQuery);

  const mutation = useMutation({
    mutationFn: (action: StatusAction) => statusActions[action].run({ data: { id: report.id } }),
    onSuccess: (_, action) => {
      toast.success(statusActions[action].done());
    },
    onError: (error) => {
      toast.error(formatError(error));
    },
    // a lost race also needs the latest status
    onSettled: () => queryClient.invalidateQueries(adminReportsQueryFilter),
  });

  const { target } = report;
  const users = reportedUsers(target);
  // a dispute closes when its trade is settled, never as a report
  const dispute = target.type === "trade";
  const allowedScopes = banScopes.filter((scope) => hasPermission(banPermissions[scope]));
  /**
   * The bans not in force on each user, on a closed report too, since a ban resolves the report it
   * was placed from.
   * A full ban doesn't hide the market one, so staff can swap the first for the second without a gap
   * the user could trade in.
   */
  const banTargets = users
    .filter((user) => user.id !== account?.user.id && user.protected === false)
    .map((user) => ({
      user,
      scopes: allowedScopes.filter(
        (scope) => (scope === "market" ? user.marketBan : user.ban) === null,
      ),
    }))
    .filter(({ scopes }) => scopes.length > 0);
  const showEscalate =
    !allowedScopes.includes("full") &&
    hasPermission({ report: ["escalate"] }) &&
    report.status === "open";
  const canResolve = !dispute && isReportOpen(report) && hasPermission({ report: ["resolve"] });
  const actions = (["escalate", "dismiss", "resolve"] as const).filter((action) =>
    action === "escalate" ? showEscalate : canResolve,
  );

  if (banTargets.length === 0 && actions.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-2.5 border-t bg-muted/40 px-4 py-3">
      <span className="text-xxs font-medium tracking-widest text-muted-foreground uppercase">
        {dispute && banTargets.length === 0
          ? m.admin_dispute_report_actions()
          : actionsCaption(
              allowedScopes.length > 0,
              users.some((user) => user.protected === true),
            )}
      </span>
      <div
        className={cn(
          "flex flex-wrap items-center gap-2",
          // a dispute's Ban buttons carry names, which wrap better than they share columns
          !dispute && "max-md:grid",
          banTargets.length === 0 ? "max-md:grid-cols-2" : "max-md:grid-cols-3",
        )}
      >
        {banTargets.map(({ user, scopes }) => (
          <BanButton
            // the scopes left after a ban start the form over
            key={`${user.id}:${scopes.join()}`}
            report={report}
            user={user}
            scopes={scopes}
            disabled={mutation.isPending}
          />
        ))}
        {actions.map((action) => (
          <Button
            key={action}
            variant={statusActions[action].variant}
            size="sm"
            className={cn("max-md:h-10", statusActions[action].className)}
            onClick={() => mutation.mutate(action)}
            disabled={mutation.isPending}
          >
            <span>{statusActions[action].label()}</span>
            {mutation.isPending && mutation.variables === action && (
              <IconLoader2 className="animate-spin" />
            )}
          </Button>
        ))}
      </div>
    </div>
  );
}

function BanButton({
  report,
  user,
  scopes,
  disabled,
}: Props & { user: ReportTargetUser; scopes: readonly BanScope[]; disabled: boolean }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        variant="destructive"
        size="sm"
        className="max-md:h-10"
        onClick={() => setOpen(true)}
        disabled={disabled}
      >
        {banLabel(report.target.type, user)}
      </Button>
      <BanUserDialog
        open={open}
        onOpenChange={setOpen}
        report={report}
        user={user}
        scopes={scopes}
      />
    </>
  );
}

function banLabel(targetType: AdminReportDetail["target"]["type"], user: ReportTargetUser) {
  switch (targetType) {
    case "user":
      return m.admin_reports_ban();
    case "message":
      return m.admin_reports_ban_sender();
    case "feedback":
      return m.admin_reports_ban_author();
    // a dispute has two parties, so each button says whose it is
    case "trade":
      return m.admin_dispute_ban_party({ username: staffUserText(user) });
  }
}

/**
 * The action bar's heading, which says why Ban is missing when the viewer
 * could otherwise ban.
 */
function actionsCaption(canBan: boolean, targetProtected: boolean) {
  if (!canBan) {
    return m.admin_reports_actions_no_ban();
  }
  return targetProtected ? m.admin_reports_actions_protected() : m.admin_reports_actions();
}
