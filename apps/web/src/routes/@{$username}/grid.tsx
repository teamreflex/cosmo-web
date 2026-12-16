import { Error } from "@/components/error-boundary";
import GridLedgerSkeleton from "@/components/grid/grid-ledger-skeleton";
import GridRenderer from "@/components/grid/grid-renderer";
import HelpDialog from "@/components/grid/help-dialog";
import { findArtistForMember } from "@/hooks/use-artists";
import { m } from "@/i18n/messages";
import { defineHead } from "@/lib/meta";
import { artistsQuery, currentAccountQuery } from "@/lib/queries/core";
import { gridSeasonQuery, gridSummaryQuery } from "@/lib/queries/grid";
import { profileIdentifier } from "@/lib/universal/cosmo-accounts";
import { gridFrontendSchema } from "@/lib/universal/parsers";
import { noop } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/@{$username}/grid")({
  component: RouteComponent,
  pendingComponent: PendingComponent,
  errorComponent: ErrorComponent,
  validateSearch: gridFrontendSchema,
  loaderDeps: ({ search: { binder, ...searchParams } }) => ({ searchParams }),
  loader: async ({ context, deps }) => {
    const [target] = await Promise.all([
      context.queryClient.query({
        ...context.targetAccountOptions,
        staleTime: "static",
      }),
      context.queryClient.query({
        ...currentAccountQuery,
        staleTime: "static",
      }),
    ]);

    // member-only URLs resolve the member's artist from the cached artist list
    let artist = deps.searchParams.artist ?? undefined;
    if (!artist && deps.searchParams.member) {
      const { artists } = await context.queryClient.query({
        ...artistsQuery,
        staleTime: "static",
      });
      artist = findArtistForMember(artists, deps.searchParams.member);
    }

    if (artist) {
      const { member, season } = deps.searchParams;
      void context.queryClient
        .query(
          gridSummaryQuery(target.cosmo.address, artist, member ?? undefined),
        )
        .catch(noop);

      // a URL naming the season needs no summary to know which one opens
      if (member && season) {
        void context.queryClient
          .query(gridSeasonQuery(target.cosmo.address, artist, member, season))
          .catch(noop);
      }
    }

    return { target };
  },
  head: ({ loaderData }) =>
    defineHead({
      title: loaderData?.target.cosmo.username
        ? m.grid_title_with_username({
            username: loaderData.target.cosmo.username,
          })
        : m.grid_title(),
      canonical:
        loaderData && `/@${profileIdentifier(loaderData.target.cosmo)}/grid`,
    }),
});

function RouteComponent() {
  const { target } = Route.useLoaderData();

  return (
    // keyed so the page's own state starts over on another profile
    <section key={target.cosmo.address} className="flex flex-col">
      <GridRenderer address={target.cosmo.address} />
      <HelpDialog />
    </section>
  );
}

function PendingComponent() {
  return (
    <div className="container flex flex-col gap-6 pt-4 pb-8">
      <GridLedgerSkeleton detail={false} />
    </div>
  );
}

function ErrorComponent() {
  return <Error message={m.grid_error_loading()} />;
}
