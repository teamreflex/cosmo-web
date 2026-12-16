import GridMemberOverview, {
  GridMemberAvatar,
} from "@/components/grid/grid-member-overview";
import GridSeasonPanel from "@/components/grid/grid-season-panel";
import GridSeasonTabs from "@/components/grid/grid-season-tabs";
import GridUnitPanel from "@/components/grid/grid-unit-panel";
import { useOwnsAccount } from "@/hooks/use-user-state";
import { m } from "@/i18n/messages";
import { gridSummaryQuery } from "@/lib/queries/grid";
import type { MemberSummary } from "@/lib/universal/grid";
import type { ValidArtist } from "@apollo/cosmo/types/common";
import { useSuspenseQuery } from "@tanstack/react-query";

type Props = {
  address: string;
  artist: ValidArtist;
  member: string | undefined;
  season: string | undefined;
  onSelectMember: (member: string) => void;
  onSelectSeason: (season: string) => void;
};

/**
 * An artist's grids for one account. With no member picked it is the overview, a tile for every
 * member the account holds grid objekts for. A picked member shows their seasons, one of them
 * open. Each state reads only the counts it shows, the overview every member's and a member's
 * page their own, and only the open season's detail is fetched (GridSeasonPanel).
 */
export default function GridLedgerView(props: Props) {
  const isOwner = useOwnsAccount(props.address);
  const { data: summary } = useSuspenseQuery(
    gridSummaryQuery(props.address, props.artist, props.member),
  );

  if (props.member === undefined) {
    if (summary.members.length === 0) return <NoData />;

    return (
      <div className="flex flex-col gap-4">
        {summary.units !== null && summary.units.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {summary.units.map((unit) => (
              <span key={unit.season}>
                <span className="font-semibold text-foreground">
                  {unit.season}
                </span>{" "}
                · {m.grid_units_title()}:{" "}
                {m.grid_max_units({ count: unit.maxUnits.toString() })}
              </span>
            ))}
          </div>
        )}
        <GridMemberOverview
          members={summary.members}
          onSelect={props.onSelectMember}
        />
      </div>
    );
  }

  const { member } = props;
  const section = summary.members.find((s) => s.member === member);
  // the season the URL names, or the member's newest
  const season =
    section?.seasons.find((s) => s.season === props.season) ??
    section?.seasons[0];
  const units =
    summary.units?.filter(
      (unit) =>
        unit.capacities.some((c) => c.member === member) ||
        unit.pairs.some((p) => p.members.includes(member)),
    ) ?? [];

  if (!section && units.length === 0) return <NoData />;

  return (
    <div className="flex flex-col gap-5">
      <MemberHeading member={member} summary={section} />

      {section && season && (
        <div className="flex flex-col gap-3">
          <GridSeasonTabs
            address={props.address}
            artist={props.artist}
            member={member}
            seasons={section.seasons}
            selected={season.season}
            onSelect={props.onSelectSeason}
          />
          <GridSeasonPanel
            // another season starts its edition rows' planning over
            key={`${member}-${season.season}`}
            address={props.address}
            artist={props.artist}
            member={member}
            summary={season}
            isOwner={isOwner}
          />
        </div>
      )}

      {units.map((unit) => (
        <GridUnitPanel key={unit.season} season={unit} member={member} />
      ))}
    </div>
  );
}

/**
 * Whose grids the page shows, with their counts across every season. A member with units alone
 * has no counts to show.
 */
function MemberHeading({
  member,
  summary,
}: {
  member: string;
  summary: MemberSummary | undefined;
}) {
  return (
    <div className="flex items-center gap-3">
      <GridMemberAvatar member={member} />
      <div className="flex min-w-0 flex-col">
        <h2 className="truncate font-cosmo text-2xl font-bold tracking-wide uppercase">
          {member}
        </h2>
        {summary !== undefined && (
          <span className="text-sm text-muted-foreground">
            <span
              className={
                summary.completable > 0
                  ? "font-semibold text-cosmo-text"
                  : undefined
              }
            >
              {m.grid_completable({ count: summary.completable.toString() })}
            </span>{" "}
            · {m.grid_overview_specials({ count: summary.specials.toString() })}
          </span>
        )}
      </div>
    </div>
  );
}

function NoData() {
  return (
    <p className="py-6 text-center text-sm text-muted-foreground">
      {m.grid_no_data()}
    </p>
  );
}
