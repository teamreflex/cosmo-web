import { singleArtistChip } from "@/components/collection/artist-value-toggle";
import { Skeleton } from "@/components/ui/skeleton";
import { type CosmoFilters, useCosmoFilters } from "@/hooks/use-cosmo-filters";
import { collectionSorts, profileSorts } from "@/lib/universal/sorts";
import type { CollectionDataSource } from "@apollo/util";
import { Suspense } from "react";
import type { Dispatch, SetStateAction } from "react";
import { ErrorBoundary } from "react-error-boundary";
import ClassFilter from "../filter-class";
import FilterDataSource from "../filter-data-source";
import LockedFilter from "../filter-locked";
import OnlineFilter from "../filter-online";
import FilterSearch from "../filter-search";
import SeasonFilter from "../filter-season";
import SortFilter from "../filter-sort";
import TransferableFilter from "../filter-transferable";
import VersionFilter from "../filter-version";
import ResetFilters from "../reset-filters";

type Props = {
  showLocked: boolean;
  setShowLocked: (showLocked: boolean | undefined) => void;
  dataSource: CollectionDataSource;
  setDataSource: Dispatch<SetStateAction<CollectionDataSource>>;
  isSpin?: boolean;
};

/**
 * used on:
 * - @/nickname
 */
export default function CollectionFilters({
  showLocked,
  setShowLocked,
  dataSource,
  setDataSource,
  isSpin,
}: Props) {
  const { filters, setFilters } = useCosmoFilters();
  const count = countActive(filters);

  function handleReset() {
    setFilters({
      member: undefined,
      artist: undefined,
      sort: undefined,
      class: undefined,
      season: undefined,
      on_offline: undefined,
      transferable: undefined,
      version: undefined,
      collectionNo: undefined,
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <LockedFilter showLocked={showLocked} setShowLocked={setShowLocked} />

      <TransferableFilter transferable={filters.transferable} onChange={setFilters} />

      <ErrorBoundary fallback={<Skeleton className="h-8 w-[119px] bg-destructive" />}>
        <Suspense
          fallback={
            <Skeleton className="h-8 w-[119px] border border-transparent dark:border-input" />
          }
        >
          <SeasonFilter
            seasons={filters.season}
            {...singleArtistChip("season", filters.artist, setFilters)}
          />
        </Suspense>
      </ErrorBoundary>

      <OnlineFilter onOffline={filters.on_offline} onChange={setFilters} />

      <ErrorBoundary fallback={<Skeleton className="h-8 w-[108px] bg-destructive" />}>
        <Suspense
          fallback={
            <Skeleton className="h-8 w-[108px] border border-transparent dark:border-input" />
          }
        >
          <ClassFilter
            classes={filters.class}
            {...singleArtistChip("class", filters.artist, setFilters)}
          />
        </Suspense>
      </ErrorBoundary>

      {!isSpin && <VersionFilter version={filters.version} onChange={setFilters} />}

      <SortFilter
        sort={filters.sort}
        onChange={setFilters}
        dataSource={dataSource}
        setDataSource={setDataSource}
        sorts={isSpin ? collectionSorts : profileSorts}
      />

      <FilterDataSource dataSource={dataSource} setDataSource={setDataSource} />

      {!isSpin && <FilterSearch />}

      <ResetFilters count={count} onReset={handleReset} />
    </div>
  );
}

function countActive(filters: CosmoFilters) {
  let n = 0;
  for (const [key, value] of Object.entries(filters)) {
    if (key === "sort") {
      if (value !== undefined && value !== "newest") n += 1;
      continue;
    }
    if (value === undefined || value === null || value === false) continue;
    if (Array.isArray(value)) n += value.length;
    else n += 1;
  }
  return n;
}
