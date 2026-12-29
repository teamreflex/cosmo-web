import { Skeleton } from "../ui/skeleton";

/**
 * The grid page while its summary loads: the member tiles alone, or with a member picked their
 * heading, the season row and an open season.
 */
export default function GridLedgerSkeleton({ detail }: { detail: boolean }) {
  if (detail) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <Skeleton className="size-11 rounded-full" />
          <Skeleton className="h-11 w-48" />
        </div>
        <div className="flex flex-col gap-3">
          <div className="flex gap-1.5 overflow-hidden">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-16 w-34 shrink-0 rounded-b-none" />
            ))}
          </div>
          <div className="flex flex-col panel px-4">
            <Skeleton className="my-4 h-5 w-56" />
            <GridEditionsSkeleton />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {Array.from({ length: 10 }).map((_, i) => (
        <Skeleton key={i} className="h-35.5 rounded-lg sm:h-22.5" />
      ))}
    </div>
  );
}

/**
 * A season's editions while they load, in the open season's own box.
 */
export function GridEditionsSkeleton() {
  return Array.from({ length: 2 }).map((_, i) => (
    <div key={i} className="flex flex-col gap-4 border-t border-border py-4" aria-hidden>
      <Skeleton className="h-9 w-64" />
      {/* room under the cards for their numbers and the reward's note */}
      <div className="grid grid-cols-4 gap-x-2 gap-y-3 pb-12.5 sm:max-w-229 sm:grid-cols-8 sm:gap-3">
        {Array.from({ length: 8 }).map((_, card) => (
          <div key={card} className="@container">
            <Skeleton className="aspect-photocard rounded-photocard" />
          </div>
        ))}
      </div>
      <Skeleton className="h-9 w-72" />
    </div>
  ));
}
