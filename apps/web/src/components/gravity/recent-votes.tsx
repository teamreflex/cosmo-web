import { m } from "@/i18n/messages";
import { formatCount } from "@/lib/client/number";
import { recentVotesQuery } from "@/lib/queries/gravity";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Timestamp } from "../ui/timestamp";

type Props = {
  pollId: number;
};

/**
 * The rail's default tab while voting: the latest votes cast, without their
 * picks — COSMO keeps those sealed until counting begins.
 */
export default function RecentVotes(props: Props) {
  const { data: votes } = useSuspenseQuery(recentVotesQuery(props.pollId));

  return (
    // the sealed panel sits opposite the rail, and the two share a height
    <div className="flex min-h-36 flex-col gap-2">
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-cosmo" />
        {m.gravity_picks_hidden()}
      </p>

      {votes.length === 0 ? (
        <p className="flex flex-1 items-center justify-center text-xs text-muted-foreground">
          {m.gravity_no_votes_yet()}
        </p>
      ) : (
        <div className="flex max-h-120 flex-col overflow-y-auto">
          {votes.map((vote) => (
            <div key={vote.id} className="flex h-8 items-center gap-2">
              <Timestamp
                date={new Date(vote.createdAt)}
                format={{ timeStyle: "medium" }}
                className="shrink-0 font-mono text-xs text-muted-foreground"
              />
              <span className="min-w-0 flex-1 truncate text-sm">
                {vote.username ?? vote.address.substring(0, 8)}
              </span>
              <span className="shrink-0 font-mono text-xs">
                {formatCount(vote.amount)} {m.common_como()}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
