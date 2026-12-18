import { Error } from "@/components/error-boundary";
import GravityHero from "@/components/gravity/gravity-hero";
import GravityList from "@/components/gravity/gravity-list";
import Overlay from "@/components/misc/overlay";
import ScrollToTop from "@/components/misc/overlay/scroll-to-top";
import SkeletonGradient from "@/components/skeleton/skeleton-overlay";
import { Skeleton } from "@/components/ui/skeleton";
import TitleHeader from "@/components/ui/title-header";
import { m } from "@/i18n/messages";
import { defineHead } from "@/lib/meta";
import { artistsQuery, selectedArtistsQuery } from "@/lib/queries/core";
import {
  activeGravitiesQuery,
  paginatedGravitiesQuery,
} from "@/lib/queries/gravity";
import { gravityPageCardPath } from "@/lib/universal/gravity-page-card";
import { OG_CARD_SIZE } from "@/lib/universal/og-card";
import { noop, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/gravity/")({
  loader: async ({ context }) => {
    const selected = await context.queryClient.query({
      ...selectedArtistsQuery,
      staleTime: "static",
    });
    const artistsFilter = selected.length > 0 ? selected : undefined;

    // prefetch gravities
    void context.queryClient
      .query(activeGravitiesQuery(artistsFilter))
      .catch(noop);
    void context.queryClient
      .infiniteQuery(paginatedGravitiesQuery(artistsFilter))
      .catch(noop);

    const { artists } = await context.queryClient.query({
      ...artistsQuery,
      staleTime: "static",
    });

    return { artists };
  },
  staleTime: 1000 * 60 * 15, // 15 minutes
  component: RouteComponent,
  pendingComponent: PendingComponent,
  errorComponent: ErrorComponent,
  head: () =>
    defineHead({
      title: m.gravity_header(),
      canonical: "/gravity",
      embed: {
        thumbnail: gravityPageCardPath(),
        thumbnailDimensions: OG_CARD_SIZE,
      },
    }),
});

function RouteComponent() {
  const { data: selected } = useSuspenseQuery(selectedArtistsQuery);
  const { artists } = Route.useLoaderData();

  const artistsFilter = selected.length > 0 ? selected : undefined;
  const { data: activeGravities } = useSuspenseQuery(
    activeGravitiesQuery(artistsFilter),
  );

  return (
    <main className="flex flex-col">
      <TitleHeader title={m.gravity_header()} />

      <div className="container flex flex-col gap-4 pt-4">
        {/* Active gravities hero */}
        <GravityHero gravities={activeGravities} artists={artists} />

        {/* Past gravities list */}
        <GravityList selectedArtists={artistsFilter} artists={artists} />
      </div>

      <Overlay>
        <ScrollToTop />
      </Overlay>
    </main>
  );
}

function PendingComponent() {
  return (
    <main className="flex flex-col">
      <TitleHeader title={m.gravity_header()} />

      <div className="relative container flex flex-col gap-4 pt-4">
        <SkeletonGradient />
        {/* Hero skeleton */}
        <Skeleton className="h-[180px] w-full rounded-xl" />
        {/* List skeleton */}
        <Skeleton className="h-[400px] w-full rounded-xl" />
      </div>
    </main>
  );
}

function ErrorComponent() {
  return <Error message={m.gravity_error_loading()} />;
}
