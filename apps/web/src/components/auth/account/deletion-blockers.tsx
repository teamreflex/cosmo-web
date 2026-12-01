import { m } from "@/i18n/messages";
import { getLocale } from "@/i18n/runtime";
import type {
  DeletionBlocker,
  LiveTradeSummary,
} from "@/lib/universal/account-deletion";
import type {
  OpenListingsBlocker,
  UnlinkBlocker,
} from "@/lib/universal/cosmo-accounts";
import { IconChevronRight } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

type Props = {
  blockers: readonly (DeletionBlocker | UnlinkBlocker)[];
};

/**
 * One row per thing that keeps the account from being deleted or a COSMO
 * account from being unlinked, each linking to the trade or the listings
 * that block it.
 */
export default function DeletionBlockerRows({ blockers }: Props) {
  // capture the time once rather than reading Date.now() during render
  const [now] = useState(() => Date.now());

  return (
    <ul className="divide-y overflow-hidden rounded-md border">
      {blockers.flatMap((blocker) => {
        switch (blocker.kind) {
          case "live-trades":
            return blocker.trades.map((trade) => (
              <LiveTradeRow key={trade.id} trade={trade} now={now} />
            ));
          case "open-listings":
            return [<OpenListingsRow key="listings" blocker={blocker} />];
          default:
            blocker satisfies never;
            return [];
        }
      })}
    </ul>
  );
}

const tradeLabels = {
  trade: m.delete_account_blocked_trade,
  purchase: m.delete_account_blocked_purchase,
  sale: m.delete_account_blocked_sale,
} satisfies Record<
  LiveTradeSummary["kind"],
  (inputs: { name: string }) => string
>;

function LiveTradeRow({
  trade,
  now,
}: {
  trade: LiveTradeSummary;
  now: number;
}) {
  return (
    <li>
      <Link
        to="/trade/$id"
        params={{ id: trade.id }}
        className="flex min-h-10 items-center justify-between gap-3 px-3 py-2 transition-colors hover:bg-muted/50"
      >
        <span className="min-w-0">
          {tradeLabels[trade.kind]({ name: `@${trade.counterparty}` })}
        </span>
        {trade.state.kind === "deadline" ? (
          <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
            {formatTimeLeft(trade.state.at.getTime() - now)}
          </span>
        ) : (
          <span className="shrink-0 text-xs text-muted-foreground">
            {m.delete_account_blocked_disputed()}
          </span>
        )}
      </Link>
    </li>
  );
}

function OpenListingsRow({ blocker }: { blocker: OpenListingsBlocker }) {
  return (
    <li>
      <Link
        to="/market/trades"
        search={{ tab: "listings" }}
        className="flex min-h-10 items-center justify-between gap-3 px-3 py-2 transition-colors hover:bg-muted/50"
      >
        <span className="min-w-0">
          {m.cosmo_unlink_blocked_listings_row({ count: blocker.count })}
        </span>
        <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
          {m.cosmo_unlink_blocked_withdraw({ count: blocker.count })}
          <IconChevronRight className="size-3.5" />
        </span>
      </Link>
    </li>
  );
}

/**
 * Hours and minutes left, such as "40h 51m".
 */
function formatTimeLeft(milliseconds: number) {
  const minutes = Math.max(0, Math.floor(milliseconds / 60_000));
  const unit = (unit: "hour" | "minute", value: number) =>
    new Intl.NumberFormat(getLocale(), {
      style: "unit",
      unit,
      unitDisplay: "narrow",
    }).format(value);

  return `${unit("hour", Math.floor(minutes / 60))} ${unit("minute", minutes % 60)}`;
}
