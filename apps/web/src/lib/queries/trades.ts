import {
  $fetchCounterMatches,
  $fetchOfferSerials,
} from "@/lib/functions/lists";
import {
  $fetchCounterContext,
  $fetchMyTrades,
  $fetchSubstituteCandidates,
  $fetchTrade,
} from "@/lib/functions/trades";
import type { MyTradesCursor, MyTradesTab } from "@/lib/universal/trades";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";

/**
 * Every trade query. Their answers depend on who is signed in, so
 * removeViewerQueries clears the prefix on account changes, and trade
 * actions invalidate it.
 */
export const tradesKey = ["trades"] as const;

/**
 * One trade's page. Chat pushes an accepted trade's changes, but a pending
 * offer has no chat yet, so while one is open its page polls for an answer
 * or its expiry.
 */
export const tradeQuery = (id: string) =>
  queryOptions({
    queryKey: [...tradesKey, "detail", id],
    queryFn: ({ signal }) => $fetchTrade({ signal, data: { tradeId: id } }),
    refetchInterval: (query) =>
      query.state.data?.trade.state.status === "pending" ? 60_000 : false,
  });

/**
 * The copies a direct offer to a Trade Matches partner would trade, for
 * the collections each side would give: the viewer's from their account
 * `address`, the partner's from each of their accounts.
 */
export const offerSerialsQuery = (
  listId: string,
  partnerId: string,
  address: string,
) =>
  queryOptions({
    queryKey: [...tradesKey, "offer-serials", listId, partnerId, address],
    queryFn: ({ signal }) =>
      $fetchOfferSerials({ signal, data: { listId, partnerId, address } }),
    staleTime: 1000 * 60,
  });

/**
 * What the recipient of a pending direct offer or counter could put in a
 * counter to it, with the copy behind each collection. An offer on a listing
 * is countered against its listing (counterContextQuery).
 */
export const counterMatchesQuery = (tradeId: string) =>
  queryOptions({
    queryKey: [...tradesKey, "counter-matches", tradeId],
    queryFn: ({ signal }) =>
      $fetchCounterMatches({ signal, data: { tradeId } }),
    staleTime: 1000 * 60,
  });

/**
 * What the counter sheet for a pending offer on a listing starts from (CounterContext).
 * Read each time the sheet opens, since the listing or the claimer's objekts may have changed.
 */
export const counterContextQuery = (tradeId: string) =>
  queryOptions({
    queryKey: [...tradesKey, "counter-context", tradeId],
    queryFn: ({ signal }) =>
      $fetchCounterContext({ signal, data: { tradeId } }),
    staleTime: 0,
    // held as briefly as suspense allows, so reopening never seeds picks from an earlier read
    gcTime: 0,
    // a refusal is the answer, and the sheet has its own Retry for anything else
    retry: false,
  });

/**
 * The drained transfers of other copies of an objekt the viewer is owed,
 * which they could accept in its place. Read each time the dialog opens,
 * since the drain may have caught up.
 */
export const substituteCandidatesQuery = (tradeId: string, itemId: number) =>
  queryOptions({
    queryKey: [...tradesKey, "substitutes", tradeId, itemId],
    queryFn: ({ signal }) =>
      $fetchSubstituteCandidates({ signal, data: { tradeId, itemId } }),
    staleTime: 0,
  });

/**
 * The viewer's trades on one My trades tab, a page at a time. Nothing
 * pushes live trades, so the Active tab refetches whenever the window
 * regains focus.
 */
export const myTradesQuery = (tab: MyTradesTab) =>
  infiniteQueryOptions({
    queryKey: [...tradesKey, "mine", tab],
    queryFn: ({ signal, pageParam }) =>
      $fetchMyTrades({ signal, data: { tab, cursor: pageParam } }),
    initialPageParam: firstPage,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    refetchOnWindowFocus: tab === "active" ? "always" : true,
  });

/**
 * The first page has no cursor. Typed as the cursor union so the query
 * infers its page param from it.
 */
const firstPage: MyTradesCursor | undefined = undefined;
