import CollectionColorsBar from "@/components/admin/collections/collection-colors-bar";
import CollectionEditor from "@/components/admin/collections/collection-editor";
import CollectionLookup from "@/components/admin/collections/collection-lookup";
import LatestCollections, {
  LatestCollectionsSkeleton,
} from "@/components/admin/collections/latest-collections";
import AdminNoAccess from "@/components/admin/no-access";
import { Skeleton } from "@/components/ui/skeleton";
import { requirePermission } from "@/hooks/use-has-permission";
import { m } from "@/i18n/messages";
import { defineHead } from "@/lib/meta";
import { adminCollectionQuery, latestCollectionsQuery } from "@/lib/queries/collections";
import { artistsQuery, filterDataQuery } from "@/lib/queries/core";
import { cn } from "@/lib/utils";
import type { Collection } from "@apollo/database/indexer/types";
import { noop, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Suspense, useState } from "react";

export const Route = createFileRoute("/admin/collections")({
  staleTime: Infinity,
  beforeLoad: ({ context }) => requirePermission(context.role, [{ site: ["manage"] }]),
  notFoundComponent: AdminNoAccess,
  loader: async ({ context }) => {
    void context.queryClient.infiniteQuery(latestCollectionsQuery()).catch(noop);

    await Promise.all([
      context.queryClient.query({ ...artistsQuery, staleTime: "static" }),
      context.queryClient.query({ ...filterDataQuery, staleTime: "static" }),
    ]);
  },
  head: () =>
    defineHead({
      title: m.admin_collections_title(),
      canonical: "/admin/collections",
    }),
  component: RouteComponent,
});

function RouteComponent() {
  const queryClient = useQueryClient();
  const [slug, setSlug] = useState("");
  const [selection, setSelection] = useState<ReadonlyMap<string, Collection>>(new Map());

  /**
   * Writes saved rows to every copy the page holds. The editor's query isn't refetched when a
   * collection is reopened, so an old copy there would show the old values and save them back.
   */
  function handleSaved(saved: Collection[]) {
    const savedById = new Map(saved.map((collection) => [collection.id, collection]));

    for (const collection of saved) {
      queryClient.setQueryData(adminCollectionQuery(collection.slug).queryKey, collection);
    }
    queryClient.setQueryData(
      latestCollectionsQuery().queryKey,
      (data) =>
        data && {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            collections: page.collections.map((c) => savedById.get(c.id) ?? c),
          })),
        },
    );
    setSelection(
      (selection) => new Map(Array.from(selection, ([id, c]) => [id, savedById.get(id) ?? c])),
    );
  }

  return (
    // room to scroll the save bar clear of the bulk edit bar, which wraps on narrow screens
    <section
      className={cn("flex flex-col gap-4 px-4 py-2", selection.size > 0 && "pb-48 lg:pb-20")}
    >
      <h1 className="text-lg font-semibold">{m.admin_collections_title()}</h1>

      <CollectionLookup onLookup={setSlug} />

      <Suspense fallback={<LatestCollectionsSkeleton />}>
        <LatestCollections
          openSlug={slug}
          onOpen={setSlug}
          selection={selection}
          onSelectionChange={setSelection}
        />
      </Suspense>

      {slug && (
        <Suspense fallback={<CollectionEditorSkeleton />}>
          <LoadedCollection slug={slug} onSaved={handleSaved} />
        </Suspense>
      )}

      <CollectionColorsBar
        openSlug={slug}
        selection={selection}
        onSelectionChange={setSelection}
        onSaved={handleSaved}
      />
    </section>
  );
}

function LoadedCollection({
  slug,
  onSaved,
}: {
  slug: string;
  onSaved: (saved: Collection[]) => void;
}) {
  const { data } = useSuspenseQuery(adminCollectionQuery(slug));

  if (!data) {
    return (
      <p className="text-sm text-muted-foreground">{m.admin_collection_not_found({ slug })}</p>
    );
  }

  return <CollectionEditor key={data.id} collection={data} onSaved={onSaved} />;
}

function CollectionEditorSkeleton() {
  return (
    <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
      <div className="@container">
        <Skeleton className="aspect-photocard w-full rounded-photocard" />
      </div>
      <div className="flex flex-col gap-4">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-64 w-full rounded-lg" />
        <Skeleton className="h-14 w-full rounded-lg" />
      </div>
    </div>
  );
}
