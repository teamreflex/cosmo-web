import { Error } from "@/components/error-boundary";
import ActiveEventsCarousel from "@/components/events/active-events-carousel";
import EventsBackground from "@/components/events/events-background";
import EventsFiltersContainer from "@/components/events/events-filters";
import EventsList from "@/components/events/events-list";
import Overlay from "@/components/misc/overlay";
import ScrollToTop from "@/components/misc/overlay/scroll-to-top";
import SkeletonGradient from "@/components/skeleton/skeleton-overlay";
import { Skeleton } from "@/components/ui/skeleton";
import { type EventsFilters, useEventsFilters } from "@/hooks/use-events-filters";
import { m } from "@/i18n/messages";
import { defineHead } from "@/lib/meta";
import { selectedArtistsQuery } from "@/lib/queries/core";
import { activeEventsQuery, erasForFilterQuery, paginatedEventsQuery } from "@/lib/queries/events";
import { eventsPageCardPath } from "@/lib/universal/events-page-card";
import { OG_CARD_SIZE } from "@/lib/universal/og-card";
import { castToArray } from "@/lib/universal/parsers";
import { validArtists } from "@apollo/cosmo/types/common";
import { eventTypeKeys, type EventWithEra } from "@apollo/database/web/types";
import { noop, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Suspense, useCallback, useState } from "react";
import * as z from "zod";

const eventsSearchSchema = z.object({
  sort: z.enum(["newest", "oldest"]).optional().catch(undefined),
  artist: z.enum(validArtists).optional().catch(undefined),
  season: castToArray(z.string()).optional().catch(undefined),
  era: z.string().optional().catch(undefined),
  type: z.enum(eventTypeKeys).optional().catch(undefined),
});

export const Route = createFileRoute("/events/")({
  validateSearch: eventsSearchSchema,
  loaderDeps: ({ search }) => ({ search }),
  loader: async ({ context, deps: { search } }) => {
    void context.queryClient.query(erasForFilterQuery).catch(noop);

    const selected = await context.queryClient.query({
      ...selectedArtistsQuery,
      staleTime: "static",
    });

    const globalSelectedIds = selected.length > 0 ? selected : undefined;
    const filteredArtists = search.artist ? [search.artist] : globalSelectedIds;

    void context.queryClient
      .infiniteQuery(paginatedEventsQuery({ artists: filteredArtists, filters: search }))
      .catch(noop);

    const activeEvents = await context.queryClient.query({
      ...activeEventsQuery(globalSelectedIds),
      staleTime: "static",
    });

    return { activeEvents };
  },
  staleTime: 1000 * 60 * 15, // 15 minutes
  component: RouteComponent,
  pendingComponent: PendingComponent,
  errorComponent: ErrorComponent,
  head: () =>
    defineHead({
      title: m.events_header(),
      canonical: "/events",
      embed: {
        thumbnail: eventsPageCardPath(),
        thumbnailDimensions: OG_CARD_SIZE,
      },
    }),
});

function RouteComponent() {
  const { activeEvents } = Route.useLoaderData();
  const { data: selected } = useSuspenseQuery(selectedArtistsQuery);
  const { filters, setFilters } = useEventsFilters();

  const [hoveredEvent, setHoveredEvent] = useState<EventWithEra | null>(null);
  const [bgEvent, setBgEvent] = useState<EventWithEra | null>(() => activeEvents[0] ?? null);

  const handleActiveChange = useCallback((event: EventWithEra | null) => {
    setBgEvent(event);
    setHoveredEvent(null);
  }, []);

  const handleHoverChange = useCallback((event: EventWithEra | null) => {
    setHoveredEvent(event);
  }, []);

  const globalSelectedIds = selected.length > 0 ? selected : undefined;
  const filteredArtists = filters.artist ? [filters.artist] : globalSelectedIds;

  return (
    <main className="container flex flex-col page">
      {/* dynamic background - extends under navbar */}
      <EventsBackground event={hoveredEvent ?? bgEvent} />

      {/* header */}
      <div className="relative z-10">
        <h1 className="title text-xl text-white drop-shadow-lg md:text-2xl">{m.events_header()}</h1>
      </div>

      {/* active events carousel */}
      <ActiveEventsCarousel
        events={activeEvents}
        onActiveChange={handleActiveChange}
        onHoverChange={handleHoverChange}
      />

      {/* all events list with filters */}
      <EventsListWithFilters
        selectedArtists={filteredArtists}
        filters={filters}
        setFilters={setFilters}
        onHoverChange={setHoveredEvent}
      />

      <Overlay>
        <ScrollToTop />
      </Overlay>
    </main>
  );
}

type EventsListWithFiltersProps = {
  selectedArtists: string[] | undefined;
  filters: EventsFilters;
  setFilters: (
    input: Partial<EventsFilters> | ((prev: EventsFilters) => Partial<EventsFilters>),
  ) => void;
  onHoverChange: (event: EventWithEra | null) => void;
};

function EventsListWithFilters({
  selectedArtists,
  filters,
  setFilters,
  onHoverChange,
}: EventsListWithFiltersProps) {
  return (
    <div className="relative z-20 mt-4 flex flex-col overflow-hidden panel bg-background/60 text-sm backdrop-blur-md">
      {/* filters row - stays visible during loading */}
      <div className="border-b border-border p-3 md:px-4">
        <EventsFiltersContainer filters={filters} setFilters={setFilters} />
      </div>

      {/* events list - suspends on filter change */}
      <Suspense fallback={<ListContentSkeleton />}>
        <EventsList
          selectedArtists={selectedArtists}
          filters={filters}
          onHoverChange={onHoverChange}
        />
      </Suspense>
    </div>
  );
}

function ListContentSkeleton() {
  return (
    <div className="relative flex flex-col divide-y">
      <SkeletonGradient />
      {Array.from({ length: 6 }).map((_, index) => (
        <Skeleton key={index} className="h-16 w-full rounded-none" />
      ))}
    </div>
  );
}

function PendingComponent() {
  return (
    <main className="container flex flex-col page">
      <h1 className="title text-xl md:text-2xl">{m.events_header()}</h1>

      {/* the carousel's middle slide: a square image over its text */}
      <div className="mx-auto mt-4 flex w-4/5 flex-col gap-3 pb-1 md:w-2/5 lg:w-[calc(25%-0.75rem)]">
        <Skeleton className="aspect-square rounded-lg" />
        <Skeleton className="h-37.5 rounded-lg md:h-31.5" />
      </div>

      <div className="relative mt-4 flex flex-col divide-y overflow-hidden panel">
        <SkeletonGradient />
        {Array.from({ length: 6 }).map((_, index) => (
          <Skeleton key={index} className="h-16 w-full rounded-none" />
        ))}
      </div>
    </main>
  );
}

function ErrorComponent() {
  return <Error message={m.events_error_loading()} />;
}
