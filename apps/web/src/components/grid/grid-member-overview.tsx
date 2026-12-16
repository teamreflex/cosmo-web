import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useArtists } from "@/hooks/use-artists";
import { m } from "@/i18n/messages";
import type { MemberSummary } from "@/lib/universal/grid";

type Props = {
  members: MemberSummary[];
  onSelect: (member: string) => void;
};

/**
 * One tile per member the account owns grid-relevant objekts for, as the artist's overview and
 * the way into a member's own grids.
 */
export default function GridMemberOverview({ members, onSelect }: Props) {
  return (
    <div
      role="group"
      aria-label={m.grid_members()}
      className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5"
    >
      {members.map((summary) => (
        <MemberTile
          key={summary.member}
          summary={summary}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

function MemberTile({
  summary,
  onSelect,
}: {
  summary: MemberSummary;
  onSelect: (member: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(summary.member)}
      // two tiles across a phone leave no room for the counts beside the avatar
      className="flex items-center gap-3 rounded-lg border border-border p-3 text-left transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none max-sm:flex-col max-sm:items-start max-sm:gap-2"
    >
      <GridMemberAvatar member={summary.member} />

      <span className="flex min-w-0 flex-col">
        <span className="truncate text-base font-semibold">
          {summary.member}
        </span>
        <span
          className={
            summary.completable > 0
              ? "text-sm font-semibold text-cosmo-text"
              : "text-sm text-muted-foreground"
          }
        >
          {m.grid_completable({ count: summary.completable.toString() })}
        </span>
        <span className="text-sm text-muted-foreground">
          {m.grid_overview_specials({ count: summary.specials.toString() })}
        </span>
      </span>
    </button>
  );
}

/**
 * A member's picture, or their initial on their colour, as a tile and the member's own heading
 * show it.
 */
export function GridMemberAvatar({ member }: { member: string }) {
  const { getMember } = useArtists();
  const profile = getMember(member);

  return (
    <Avatar className="size-11 shrink-0">
      <AvatarImage src={profile?.profileImageUrl} alt="" />
      <AvatarFallback style={{ backgroundColor: profile?.primaryColorHex }}>
        {member.charAt(0)}
      </AvatarFallback>
    </Avatar>
  );
}
