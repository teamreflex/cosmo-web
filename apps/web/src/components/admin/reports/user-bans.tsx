import StaffUserName from "@/components/admin/staff-user-name";
import { Button } from "@/components/ui/button";
import { Timestamp } from "@/components/ui/timestamp";
import { useHasPermission } from "@/hooks/use-has-permission";
import { m } from "@/i18n/messages";
import { formatError } from "@/lib/client/errors";
import { auditBanLength } from "@/lib/client/staff-audit";
import { $liftMarketBan } from "@/lib/functions/market-ban";
import { $unbanUser } from "@/lib/functions/staff-users";
import { adminReportsQueryFilter } from "@/lib/queries/reports";
import { banPermissions, type BanScope, type ReportTargetUser } from "@/lib/universal/reports";
import type { BanHistoryEntry } from "@/lib/universal/staff-audit";
import { staffUserText } from "@/lib/universal/staff-users";
import { IconBan, IconLoader2 } from "@tabler/icons-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

const scopes = {
  full: {
    until: m.admin_reports_banned_until,
    permanent: m.admin_reports_banned_permanently,
    lift: $unbanUser,
    liftLabel: m.admin_reports_unban,
    lifted: m.admin_reports_unbanned,
  },
  market: {
    until: m.admin_reports_market_banned_until,
    permanent: m.admin_reports_market_banned_permanently,
    lift: $liftMarketBan,
    liftLabel: m.admin_reports_lift_market_ban,
    lifted: m.admin_reports_market_ban_lifted,
  },
} as const;

const historyLabels = {
  "user:ban": m.admin_ban_history_full,
  "user:unban": m.admin_ban_history_full_lifted,
  "user:market-ban": m.admin_ban_history_market,
  "user:market-unban": m.admin_ban_history_market_lifted,
} satisfies Record<BanHistoryEntry["action"], () => string>;

type Props = {
  user: ReportTargetUser;
  // whether to head it with their name, on a report about more than one user
  named: boolean;
};

/**
 * The bans in force on whoever a report is about, each with its lift button for staff who may, over
 * every ban staff ever placed on them or lifted, which only staff who can ban are sent.
 * Shows nothing for a user who was never banned.
 */
export default function UserBans({ user, named }: Props) {
  const history = user.banHistory ?? [];
  if (user.ban === null && user.marketBan === null && history.length === 0) {
    return null;
  }

  return (
    <section className="flex flex-col gap-3 border-t px-4 py-3.5">
      {named && <StaffUserName user={user} className="self-start text-sm font-medium" />}
      {user.ban !== null && <ActiveBan user={user} scope="full" until={user.ban.until} />}
      {user.marketBan !== null && (
        <ActiveBan user={user} scope="market" until={user.marketBan.until} />
      )}
      {history.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-xxs font-medium tracking-widest text-muted-foreground uppercase">
            {m.admin_ban_history()}
          </h3>
          <ul className="flex flex-col gap-2.5 text-sm">
            {history.map((entry) => (
              <HistoryEntry key={entry.id} entry={entry} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function ActiveBan({
  user,
  scope,
  until,
}: {
  user: ReportTargetUser;
  scope: BanScope;
  until: Date | null;
}) {
  const hasPermission = useHasPermission();
  const queryClient = useQueryClient();
  const ban = scopes[scope];
  const mutation = useMutation({
    mutationFn: () => ban.lift({ data: { userId: user.id } }),
    onSuccess: async () => {
      toast.success(ban.lifted({ username: staffUserText(user) }));
      await queryClient.invalidateQueries(adminReportsQueryFilter);
    },
    onError: (error) => {
      toast.error(formatError(error));
    },
  });

  return (
    <div className="flex min-h-8 items-center gap-2 text-sm text-destructive">
      <IconBan className="size-4 shrink-0" />
      <span>
        {until === null ? (
          ban.permanent()
        ) : (
          <>
            {ban.until()} <Timestamp date={until} format={{ dateStyle: "medium" }} />
          </>
        )}
      </span>
      {hasPermission(banPermissions[scope]) && user.protected === false && (
        <Button
          variant="outline"
          size="sm"
          className="ml-auto shrink-0 text-foreground max-md:h-10"
          onClick={() => mutation.mutate()}
          disabled={mutation.isPending}
        >
          <span>{ban.liftLabel()}</span>
          {mutation.isPending && <IconLoader2 className="animate-spin" />}
        </Button>
      )}
    </div>
  );
}

function HistoryEntry({ entry }: { entry: BanHistoryEntry }) {
  return (
    <li className="flex flex-col gap-0.5">
      <span>
        {historyLabels[entry.action]()}
        {"expiresIn" in entry && ` · ${auditBanLength(entry.expiresIn)}`}
      </span>
      {"reason" in entry && (
        <q className="wrap-anywhere text-muted-foreground italic">{entry.reason}</q>
      )}
      <span className="text-xs text-muted-foreground">
        {entry.staff === null ? (
          m.admin_reports_deleted_user()
        ) : (
          <StaffUserName user={entry.staff} />
        )}
        {" · "}
        <Timestamp date={entry.createdAt} format={{ dateStyle: "medium", timeStyle: "short" }} />
      </span>
    </li>
  );
}
