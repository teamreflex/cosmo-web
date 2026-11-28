import { currentAccountQuery } from "@/lib/queries/core";
import { tradeListingQuery } from "@/lib/queries/trade-listings";
import {
  candidatePanel,
  type ListingViewer,
  type TradeListing,
} from "@/lib/universal/trade-listings";
import { isEqual } from "@apollo/util";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { notFound } from "@tanstack/react-router";
import { useDeferredValue, useEffect, useState } from "react";
import type { Notice } from "./listing-status";
import ListingView, { type ListingRole } from "./listing-view";

type Props = {
  id: string;
};

/**
 * A trade listing. A closed listing shows how it ended; an open one shows
 * the viewer's role as the server's answer names it. A lost race or a
 * changed listing stays on the page as a strip under the header, whatever
 * the refetch turns the page into. A candidate with several accounts picks
 * which one gives, and the page is read again for it, keeping the last
 * answer on screen, its actions held, until the new one arrives.
 */
export default function ListingDetail({ id }: Props) {
  const queryClient = useQueryClient();
  const { data: account } = useSuspenseQuery(currentAccountQuery);
  const accounts = account?.cosmoAccounts ?? [];
  const [pickedAccount, setAccount] = useState<string>();
  // an extra account the viewer picked; the primary, or one they no longer hold, is no choice, under the key the route's loader filled
  const address =
    pickedAccount !== undefined &&
    accounts.some(
      (link) => !link.isPrimary && isEqual(link.address, pickedAccount),
    )
      ? pickedAccount
      : undefined;
  const readAs = useDeferredValue(address);
  const { data: page } = useSuspenseQuery(tradeListingQuery(id, readAs));
  const [notice, setNotice] = useState<Notice | null>(null);
  const [picked, setOption] = useState<number | null>(null);
  const loading = address !== readAs;
  /**
   * The server reads an account the viewer no longer holds, as one unlinked
   * in another tab, as their primary; the account list then refetches, which
   * drops the stale pick.
   */
  const stale =
    !loading &&
    readAs !== undefined &&
    page?.viewer.role === "candidate" &&
    !isEqual(page.viewer.address, readAs);
  useEffect(() => {
    if (stale) {
      void queryClient.invalidateQueries({
        queryKey: currentAccountQuery.queryKey,
      });
    }
  }, [stale, queryClient]);
  if (page === null) throw notFound();

  const { listing, viewer } = page;
  const role = listingRole(listing, viewer);
  const option = shownOption(listing, viewer, picked);
  return (
    <ListingView
      // the picks start over inside the view, so new data never closes a dialog
      key={role.role}
      listing={listing}
      role={role}
      option={option}
      onOption={setOption}
      accounts={accounts}
      account={{
        // the primary leads the list
        address: loading ? (address ?? accounts[0]?.address) : undefined,
        loading,
      }}
      onAccount={(next) => {
        setAccount(next);
        setNotice(null);
      }}
      notice={notice}
      onNotice={setNotice}
    />
  );
}

/**
 * The option a picking viewer gives: the one they picked while the listing
 * still has it, else the first they can fill, else the first.
 */
function shownOption(
  listing: TradeListing,
  viewer: ListingViewer,
  picked: number | null,
) {
  if (picked !== null && picked < listing.options.length) return picked;
  if (viewer.role !== "candidate") return 0;
  return Math.max(
    viewer.options.findIndex((option) => option.units > 0),
    0,
  );
}

function listingRole(
  listing: TradeListing,
  viewer: ListingViewer,
): ListingRole {
  if (listing.state.status !== "open") {
    return {
      role: "closed",
      state: listing.state,
      tradeId: viewer.role === "closed" ? viewer.tradeId : null,
    };
  }
  switch (viewer.role) {
    case "anonymous":
      return { role: "signed_out" };
    // one read of the listing row answers both halves
    case "closed":
      throw new Error(
        `listing ${listing.id} is open but its viewer read it closed`,
      );
    case "unlinked":
    case "poster":
    case "claimer":
    case "offerer":
      return viewer;
    case "candidate": {
      const panel = candidatePanel(listing, viewer);
      switch (panel) {
        case "picker":
          return { role: "picker", viewer };
        case "blocked":
        case "busy":
          return { role: "refused", reason: panel };
      }
    }
  }
}
