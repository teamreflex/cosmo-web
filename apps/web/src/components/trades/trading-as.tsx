import { useLinksSeveral } from "@/hooks/use-user-state";
import { m } from "@/i18n/messages";
import { cn } from "@/lib/utils";

type Props = {
  // the username of the viewer's account pinned on their side, null when it has none
  name: string | null;
  // the trade has ended, so it reads in the past tense
  ended?: boolean;
  className?: string;
};

/**
 * Which of the viewer's COSMO accounts their side of a trade runs from. A
 * viewer who links one account sees nothing, since it can only be that one.
 */
export default function TradingAs({ name, ended = false, className }: Props) {
  const several = useLinksSeveral();
  if (!several || name === null) return null;

  return (
    <span
      className={cn(
        "flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground",
        className,
      )}
    >
      <img
        src="/cosmo.webp"
        alt=""
        className="size-4 shrink-0 rounded-sm ring ring-border dark:ring-0"
      />
      <span className="truncate">
        {ended ? m.trade_traded_as({ name }) : m.trade_trading_as({ name })}
      </span>
    </span>
  );
}
