import { m } from "@/i18n/messages";
import { gridSeasonQuery } from "@/lib/queries/grid";
import type { SeasonSummary } from "@/lib/universal/grid";
import { getSeasonColor } from "@/lib/universal/seasons";
import { cn } from "@/lib/utils";
import type { ValidArtist } from "@apollo/cosmo/types/common";
import { noop, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

type Props = {
  address: string;
  artist: ValidArtist;
  member: string;
  seasons: SeasonSummary[];
  selected: string;
  onSelect: (season: string) => void;
};

/**
 * The seasons a member holds grid objekts in, newest first, one of them open. Each says how many
 * grids it can complete now, or how many of its numbers are held, so the row reads as the
 * member's summary across seasons. Pointing at a season starts fetching it.
 */
export default function GridSeasonTabs(props: Props) {
  const queryClient = useQueryClient();
  const row = useRef<HTMLDivElement>(null);
  const preload = (season: string) =>
    void queryClient
      .query(gridSeasonQuery(props.address, props.artist, props.member, season))
      .catch(noop);

  /**
   * Brings the open season to the middle of the row, since one the URL names may sit outside
   * what the row shows. Only the row scrolls, never the page. The row is `relative` so that a
   * button's `offsetLeft` is measured from it.
   */
  useEffect(() => {
    const pressed = row.current?.querySelector<HTMLElement>(
      '[aria-pressed="true"]',
    );
    if (row.current && pressed) {
      row.current.scrollLeft =
        pressed.offsetLeft -
        (row.current.clientWidth - pressed.offsetWidth) / 2;
    }
  }, [props.selected]);

  return (
    <div
      ref={row}
      role="group"
      aria-label={m.common_season()}
      className="relative flex gap-1.5 overflow-x-auto"
    >
      {props.seasons.map((summary) => {
        const selected = summary.season === props.selected;
        const color = getSeasonColor(summary.season);
        return (
          <button
            key={summary.season}
            type="button"
            aria-pressed={selected}
            onPointerEnter={() => preload(summary.season)}
            onFocus={() => preload(summary.season)}
            onClick={
              selected ? undefined : () => props.onSelect(summary.season)
            }
            className={cn(
              "flex min-w-34 shrink-0 flex-col gap-1 rounded-t-lg border border-b-3 border-border px-3 pt-2.5 pb-2 text-left transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none",
              selected && "bg-secondary",
            )}
            style={
              selected && color !== null
                ? { borderBottomColor: color }
                : undefined
            }
          >
            <span className="flex items-center gap-1.5">
              {color !== null && (
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: color }}
                />
              )}
              <span
                className={cn(
                  "font-cosmo text-sm font-bold tracking-wide whitespace-nowrap uppercase",
                  !selected && "text-muted-foreground",
                )}
              >
                {summary.season}
              </span>
            </span>
            <span
              className={cn(
                "text-sm tabular-nums",
                summary.completable > 0
                  ? "font-semibold text-cosmo-text"
                  : "text-muted-foreground",
              )}
            >
              {summary.completable > 0
                ? m.grid_completable({ count: summary.completable.toString() })
                : m.grid_season_held({
                    held: summary.held.toString(),
                    numbers: summary.numbers.toString(),
                  })}
            </span>
          </button>
        );
      })}
    </div>
  );
}
