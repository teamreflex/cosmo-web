import { listingRatio } from "@/lib/client/trade-listings";
import {
  type CandidateOption,
  type ListingAt,
  type ListingFeedWant,
  type ListingPick,
  optionParts,
  toggleOffered,
} from "@/lib/universal/trade-listings";
import {
  fitsWant,
  scaleWants,
  takesEachOnce,
  type TradeWant,
} from "@apollo/trades/allocate";
import { validateAssignment } from "@apollo/trades/assignment";
import { totalWanted } from "@apollo/trades/composer";
import type { ListingAcceptance } from "@apollo/trades/lifecycle";
import { useState } from "react";

export type PickerRow = {
  want: ListingFeedWant;
  trade: TradeWant;
};

/**
 * What Accept or Make an offer froze for the confirm dialog: how many
 * units, the pool objekts the viewer gets, their picks, one list per want
 * row, whether the viewer chose to make an offer, and when, which the
 * trade's deadline or the offer's expiry counts from.
 */
export type ConfirmSnapshot = {
  units: number;
  offered: number[];
  picked: ListingPick[][];
  offer: boolean;
  frozenAt: Date;
};

/**
 * What the picks start from: how many units, the pool objekts taken and the
 * copies picked per want row.
 */
type PicksStart = {
  units: number;
  offered: number[];
  picked: ListingPick[][];
};

/**
 * The viewer's claim on the option they give as they build it: how many
 * units, the pool objekts they get, their picks per want row, and whether
 * it all fits. A bundle (no `ratio`) takes its whole pool, so it has no
 * units or pool picks to choose, and a buy listing has no pool to pick
 * from. It starts from `start`, an offer being countered, or from nothing
 * picked at one unit. Null unless the viewer is picking.
 */
export function useListingPicks(
  listing: Pick<ListingAt, "units" | "items" | "wants" | "payment">,
  // what the viewer can give for that option
  viewer: CandidateOption | null,
  rows: PickerRow[],
  // whether Accept claims, sends an offer, or the viewer picks which
  acceptance: ListingAcceptance,
  start?: PicksStart,
) {
  // a buy listing has no pool, so its units take none of it
  const unitSize = listing.units.kind === "pool" ? listing.units.unitSize : 0;
  const wants = rows.map((row) => row.trade);
  const free = listing.items.flatMap((item) =>
    item.availability.kind === "free" ? [item.tokenId] : [],
  );
  const [state, setState] = useState(
    (): PicksStart =>
      start ?? {
        units: 1,
        offered: [],
        picked: rows.map((): ListingPick[] => []),
      },
  );
  if (viewer === null) return null;

  const { units } = state;
  // another trade may have brought a pick's collection to a row that takes each once
  const fitting = (rowPicks: readonly ListingPick[][]) =>
    rowPicks.map((picks, index) => {
      const want = wants[index];
      return want === undefined
        ? picks
        : picks.filter((pick) => fitsWant(want, pick.attributes));
    });
  const picked = fitting(state.picked);
  const ratio = listingRatio(listing, listing.items.length);
  const offeredCount = unitSize * units;
  // a bundle takes its whole pool, so only a ratio's pool picks are the viewer's to make
  const offered =
    ratio === null
      ? free.slice(0, offeredCount)
      : state.offered.filter((tokenId) => free.includes(tokenId));
  const scaled = scaleWants(wants, units);
  const giveTotal = totalWanted(scaled);
  const update = (next: (current: typeof state) => Partial<typeof state>) =>
    setState((current) => {
      const shown = { ...current, picked: fitting(current.picked) };
      return { ...shown, ...next(shown) };
    });

  return {
    viewer,
    units,
    // the most the viewer can take; the stepper starts at one even when they can't fill it
    maxUnits: Math.max(viewer.units, 1),
    ratio,
    freeCount: free.length,
    // a buy listing's units, which bound the stepper in place of a pool
    buying: listing.units.kind === "buy" ? listing.units : null,
    acceptance,
    offered,
    offeredCount,
    picked,
    // the want rows at this many units
    wants: scaled,
    // the listing's payment for each unit, on whichever side sends it
    payment: listing.payment,
    // what each side of the claim does
    parts: optionParts(listing),
    valid:
      offered.length === offeredCount &&
      validateAssignment(
        scaled,
        picked.map((picks) => picks.map((pick) => pick.tokenId)),
        new Map(picked.flat().map((pick) => [pick.tokenId, pick.attributes])),
      ),
    giveTotal,
    pickedCount:
      offered.length + picked.reduce((total, picks) => total + picks.length, 0),
    total: offeredCount + giveTotal,
    short: viewer.rows.reduce((total, row) => total + row.missing, 0),
    freeze: (offer: boolean): ConfirmSnapshot => ({
      units,
      offered,
      picked,
      offer,
      frozenAt: new Date(),
    }),
    /**
     * Takes that many units: the pool picks and each want row keep what
     * they can.
     */
    setUnits: (next: number) => {
      const clamped = Math.min(Math.max(next, 1), Math.max(viewer.units, 1));
      update((current) => ({
        units: clamped,
        offered: current.offered
          .filter((tokenId) => free.includes(tokenId))
          .slice(0, unitSize * clamped),
        picked: current.picked.map((picks, index) =>
          picks.slice(0, (wants[index]?.count ?? 0) * clamped),
        ),
      }));
    },
    toggleOffered: (tokenId: number) =>
      update((current) => ({
        offered: toggleOffered(
          current.offered.filter((shown) => free.includes(shown)),
          tokenId,
          unitSize * current.units,
        ),
      })),
    // a pool pick the server says another trade took
    dropOffered: (tokenId: number) =>
      update((current) => ({
        offered: current.offered.filter((shown) => shown !== tokenId),
      })),
    // a copy the server says can't be given, out of whichever row holds it
    dropPicked: (tokenId: number) =>
      update((current) => ({
        picked: current.picked.map((picks) =>
          picks.filter((shown) => shown.tokenId !== tokenId),
        ),
      })),
    /**
     * Takes a copy out of the row, or adds it while the row has room and it
     * fits the row, in place of another copy of its collection on a row that
     * takes each once. The picker lists only what fits, so the fit check only
     * mirrors the server's rule.
     */
    toggle: (row: number, pick: ListingPick) =>
      update((current) => ({
        picked: current.picked.map((picks, index) => {
          if (index !== row) return picks;
          if (picks.some((shown) => shown.tokenId === pick.tokenId)) {
            return picks.filter((shown) => shown.tokenId !== pick.tokenId);
          }
          const want = wants[row];
          if (want === undefined || !fitsWant(want, pick.attributes)) {
            return picks;
          }
          const kept = takesEachOnce(want)
            ? picks.filter(
                (shown) => shown.attributes.slug !== pick.attributes.slug,
              )
            : picks;
          return kept.length < want.count * current.units
            ? [...kept, pick]
            : picks;
        }),
      })),
  };
}

export type Picks = NonNullable<ReturnType<typeof useListingPicks>>;
