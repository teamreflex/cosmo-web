import GridEditionRow from "@/components/grid/grid-edition-row";
import { GridEditionsSkeleton } from "@/components/grid/grid-ledger-skeleton";
import { m } from "@/i18n/messages";
import { gridSeasonQuery } from "@/lib/queries/grid";
import type { SeasonSummary } from "@/lib/universal/grid";
import { getSeasonColor } from "@/lib/universal/seasons";
import type { ValidArtist } from "@apollo/cosmo/types/common";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Suspense } from "react";

type Props = {
  address: string;
  artist: ValidArtist;
  member: string;
  summary: SeasonSummary;
  isOwner: boolean;
};

/**
 * One member's season: its heading from the summary's counts, which shows at once, over its
 * editions, which load for this season alone.
 */
export default function GridSeasonPanel(props: Props) {
  const color = getSeasonColor(props.summary.season);

  return (
    <section className="flex flex-col rounded-lg border border-border px-4 sm:px-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-4">
        {color !== null && (
          <span
            aria-hidden
            className="size-3 rounded-full"
            style={{ backgroundColor: color }}
          />
        )}
        <h3 className="font-cosmo text-xl font-bold tracking-wide uppercase">
          {props.summary.season}
        </h3>
        <span className="text-sm text-muted-foreground sm:ml-auto">
          {m.grid_completable({ count: props.summary.completable.toString() })}{" "}
          ·{" "}
          {m.grid_overview_specials({
            count: props.summary.specials.toString(),
          })}
        </span>
      </div>

      <Suspense fallback={<GridEditionsSkeleton />}>
        <SeasonEditions {...props} />
      </Suspense>
    </section>
  );
}

function SeasonEditions(props: Props) {
  const { data } = useSuspenseQuery(
    gridSeasonQuery(
      props.address,
      props.artist,
      props.member,
      props.summary.season,
    ),
  );

  if (data === null) {
    return (
      <p className="border-t border-border py-6 text-center text-sm text-muted-foreground">
        {m.grid_no_data()}
      </p>
    );
  }

  return data.editions.map((edition) => (
    <GridEditionRow
      key={edition.edition}
      member={props.member}
      season={data.season}
      edition={edition}
      isOwner={props.isOwner}
    />
  ));
}
