import { m } from "@/i18n/messages";
import { formatCount } from "@/lib/client/trade-listings";
import { openListingCountQuery } from "@/lib/queries/listing-feed";
import type { ListingFeedCursor } from "@/lib/universal/schema/listing-feed";
import type { ListingFeedPage } from "@/lib/universal/trade-listings";
import { IconArrowsExchange, IconHeartBroken, IconRefresh } from "@tabler/icons-react";
import {
  type DefaultError,
  type InfiniteData,
  QueryErrorResetBoundary,
  type QueryKey,
  useSuspenseInfiniteQuery,
  type UseSuspenseInfiniteQueryOptions,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { Suspense } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { InfiniteQueryNext } from "../infinite-query-pending";
import Portal from "../portal";
import { Button } from "../ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../ui/empty";
import { Skeleton } from "../ui/skeleton";
import ListingFeedHeader from "./listing-feed-header";
import ListingFeedRow from "./listing-feed-row";
import ListingFeedSkeleton from "./listing-feed-skeleton";
import { SlipItems, SlipList } from "./slip";

type Props<TQueryKey extends QueryKey> = {
  options: UseSuspenseInfiniteQueryOptions<
    ListingFeedPage,
    DefaultError,
    InfiniteData<ListingFeedPage>,
    TQueryKey,
    ListingFeedCursor | undefined
  >;
  /** whether any filter or the navbar's artists narrow the feed */
  filtered: boolean;
  /** clears the page's filters, or null when none are set */
  onReset: (() => void) | null;
};

export default function ListingFeed<TQueryKey extends QueryKey>(props: Props<TQueryKey>) {
  return (
    <QueryErrorResetBoundary>
      {({ reset }) => (
        <ErrorBoundary
          onReset={reset}
          fallbackRender={({ resetErrorBoundary }) => (
            <div className="flex w-full flex-col items-center gap-2 py-12">
              <IconHeartBroken className="size-12" />
              <p>{m.market_listings_error()}</p>
              <Button variant="outline" onClick={resetErrorBoundary}>
                <IconRefresh /> {m.common_retry()}
              </Button>
            </div>
          )}
        >
          <Suspense fallback={<ListingFeedSkeleton />}>
            <Rows {...props} />
          </Suspense>
        </ErrorBoundary>
      )}
    </QueryErrorResetBoundary>
  );
}

function Rows<TQueryKey extends QueryKey>({ options, filtered, onReset }: Props<TQueryKey>) {
  const query = useSuspenseInfiniteQuery(options);
  const rows = [
    ...new Map(query.data.pages.flatMap((page) => page.rows).map((row) => [row.id, row])).values(),
  ];

  if (rows.length === 0) {
    return (
      <Empty className="panel-slot">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <IconArrowsExchange />
          </EmptyMedia>
          <EmptyTitle>
            {filtered ? m.market_listings_empty_filtered() : m.market_listings_empty()}
          </EmptyTitle>
          <EmptyDescription>
            {filtered ? m.market_listings_empty_filtered_body() : m.market_listings_empty_body()}
          </EmptyDescription>
        </EmptyHeader>
        {onReset !== null && (
          <EmptyContent>
            <Button variant="outline" size="sm" onClick={onReset}>
              {m.filter_reset()}
            </Button>
          </EmptyContent>
        )}
      </Empty>
    );
  }

  return (
    <SlipList>
      <ListingFeedHeader />

      <SlipItems render={<ol />}>
        {rows.map((row) => (
          <ListingFeedRow key={row.id} row={row} />
        ))}
      </SlipItems>

      <Portal to="#pagination">
        <InfiniteQueryNext
          status={query.status}
          hasNextPage={query.hasNextPage}
          isFetchingNextPage={query.isFetchingNextPage}
          isFetchNextPageError={query.isFetchNextPageError}
          fetchNextPage={query.fetchNextPage}
        />
      </Portal>
    </SlipList>
  );
}

/**
 * The header's count of every open listing, an icon and a number as the
 * objekt views show theirs. It says nothing about filters, so the page shows
 * it only while nothing narrows the feed.
 */
export function OpenListingCount() {
  return (
    <ErrorBoundary fallback={null}>
      <Suspense fallback={<Skeleton className="h-4 w-12" />}>
        <Count />
      </Suspense>
    </ErrorBoundary>
  );
}

function Count() {
  const { data: count } = useSuspenseQuery(openListingCountQuery);
  const formatted = formatCount(count);

  return (
    <div className="flex h-4 items-center gap-2 text-muted-foreground">
      <IconArrowsExchange aria-hidden className="size-4" />
      <p className="text-xxs tracking-widest tabular-nums sm:text-xs">
        <span aria-hidden>{formatted}</span>
        <span className="sr-only">{m.market_listings_open_count({ count, formatted })}</span>
      </p>
    </div>
  );
}
