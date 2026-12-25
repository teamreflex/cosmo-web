import { getVariantGradient, getVariantRibbon } from "@/components/objekt/variant-gradients";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { m } from "@/i18n/messages";
import { getObjektFrontImageUrl } from "@/lib/client/objekt-util";
import { latestCollectionsQuery } from "@/lib/queries/collections";
import { cn } from "@/lib/utils";
import type { Collection } from "@apollo/database/indexer/types";
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { useSuspenseInfiniteQuery } from "@tanstack/react-query";
import { startTransition, useState } from "react";

type Props = {
  openSlug: string;
  onOpen: (slug: string) => void;
  /** the collections ticked for a bulk edit, by id, which can span pages */
  selection: ReadonlyMap<string, Collection>;
  onSelectionChange: (selection: ReadonlyMap<string, Collection>) => void;
};

export default function LatestCollections({
  openSlug,
  onOpen,
  selection,
  onSelectionChange,
}: Props) {
  const [page, setPage] = useState(0);
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useSuspenseInfiniteQuery(latestCollectionsQuery());

  const pageIndex = Math.min(page, data.pages.length - 1);
  const current = data.pages[pageIndex];
  if (!current) {
    return null;
  }

  function handleNext() {
    startTransition(async () => {
      // only fetch when stepping past the pages already in the cache
      if (pageIndex + 1 >= data.pages.length) {
        await fetchNextPage();
      }
      setPage(pageIndex + 1);
    });
  }

  function handleToggle(collection: Collection) {
    const next = new Map(selection);
    if (!next.delete(collection.id)) {
      next.set(collection.id, collection);
    }
    onSelectionChange(next);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">{m.admin_latest_collections()}</h2>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={current.collections.every((collection) => selection.has(collection.id))}
            onClick={() =>
              onSelectionChange(
                new Map([
                  ...selection,
                  ...current.collections.map((collection) => [collection.id, collection] as const),
                ]),
              )
            }
          >
            {m.admin_latest_select_page()}
          </Button>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {pageIndex * current.perPage + 1}&ndash;
            {pageIndex * current.perPage + current.collections.length}
          </span>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={m.admin_latest_prev()}
            disabled={pageIndex === 0}
            onClick={() => setPage(pageIndex - 1)}
          >
            <IconChevronLeft />
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label={m.admin_latest_next()}
            disabled={isFetchingNextPage || (pageIndex === data.pages.length - 1 && !hasNextPage)}
            onClick={handleNext}
          >
            <IconChevronRight />
          </Button>
        </div>
      </div>

      <div
        className={cn(
          "grid grid-cols-2 gap-2.5 transition-opacity sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6",
          isFetchingNextPage && "opacity-60",
        )}
      >
        {current.collections.map((collection) => (
          <CollectionChip
            key={collection.id}
            collection={collection}
            isOpen={collection.slug === openSlug}
            onOpen={() => onOpen(collection.slug)}
            isSelected={selection.has(collection.id)}
            onToggle={() => handleToggle(collection)}
          />
        ))}
      </div>
    </div>
  );
}

export function LatestCollectionsSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-8 w-36" />
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        {Array.from({ length: 24 }, (_, i) => (
          <Skeleton key={i} className="h-18 rounded-sm" />
        ))}
      </div>
    </div>
  );
}

function CollectionChip({
  collection,
  isOpen,
  onOpen,
  isSelected,
  onToggle,
}: {
  collection: Collection;
  isOpen: boolean;
  onOpen: () => void;
  isSelected: boolean;
  onToggle: () => void;
}) {
  const background = collection.backgroundColor || "#333";
  const variantGradient = getVariantGradient(collection);
  const variantRibbon = getVariantRibbon(collection);
  const tileBackground = variantGradient
    ? `linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.55) 70%, rgba(0,0,0,0.8) 100%), repeating-linear-gradient(135deg, rgba(0,0,0,0.12) 0 2px, transparent 2px 8px), ${variantGradient}`
    : `linear-gradient(180deg, ${background}33 0%, ${background}08 60%, rgba(0,0,0,.35) 100%), repeating-linear-gradient(135deg, ${background}14 0 2px, transparent 2px 8px)`;
  const ribbonBackground = variantRibbon ?? background;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={onOpen}
        title={collection.collectionId}
        className={cn(
          "flex h-18 w-full overflow-hidden rounded-sm border border-border transition-shadow hover:shadow-md",
          isOpen && "border-cosmo ring-2 ring-cosmo/25",
          isSelected && "ring-2 ring-foreground",
        )}
      >
        <img
          src={getObjektFrontImageUrl(collection, "xs")}
          alt={collection.collectionId}
          width={48}
          height={72}
          decoding="async"
          className="h-full w-12 shrink-0 object-cover object-top"
        />
        <div
          className="relative flex min-w-0 flex-1 flex-col items-start justify-between px-2 py-1.5 dark:[&>*]:[text-shadow:_0_1px_2px_rgba(0,0,0,0.9)]"
          style={{ background: tileBackground }}
        >
          <div className="text-xxs font-bold tracking-widest text-foreground uppercase">
            {collection.season}
          </div>
          <div className="max-w-full truncate font-cosmo text-sm leading-none font-black text-foreground uppercase">
            {collection.member}
          </div>
          <div className="font-mono text-xs text-foreground tabular-nums">
            {collection.collectionNo}
          </div>
        </div>
        <div className="w-3 shrink-0" style={{ background: ribbonBackground }} />
      </button>

      <Checkbox
        aria-label={m.admin_collection_select({ collectionId: collection.collectionId })}
        checked={isSelected}
        onCheckedChange={onToggle}
        className="absolute right-5 bottom-2 border-foreground/70 bg-background/60"
      />
    </div>
  );
}
