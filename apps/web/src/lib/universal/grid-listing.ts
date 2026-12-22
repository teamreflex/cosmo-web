import { MAX_POOL } from "@apollo/trades/caps";
import { type GridToken, type NumberPool, sparesFor } from "./grid";
import { type ListingFormValues, stepUnitSize } from "./trade-listing-form";

// a listing's terms as the composer's values, and the spare copies they offer
export type GridListingTerms = {
  values: ListingFormValues;
  spares: GridToken[];
};

/**
 * The listing that trades an edition's spare copies (sparesFor()) for the copies it is short of
 * to complete `target` grids. It offers no more spares than copies are missing, so its trades
 * can't bring in more than the grids need, and with fewer it covers what it can. One trade gives
 * one spare for one copy of any collection of a short number, A or Z, since either completes a
 * grid.
 */
export function gridListingTerms(
  numbers: NumberPool[],
  target: number,
  held: ReadonlySet<number>,
): GridListingTerms {
  const short = numbers.filter((pool) => pool.usable < target);
  const spares = sparesFor(
    numbers,
    target,
    held,
    Math.min(
      short.reduce((missing, pool) => missing + target - pool.usable, 0),
      MAX_POOL,
    ),
  );
  const wanted = short.flatMap((pool) => pool.slugs);
  const [only, ...others] = wanted;

  return {
    values: {
      offered: spares.map((token) => ({ tokenId: Number(token.tokenId) })),
      unitSize: stepUnitSize(1, spares.length),
      maxUnits: undefined,
      // it closes when its spares run out, since either copy of a number fills the same gap
      trades: undefined,
      options: [
        only === undefined
          ? []
          : others.length === 0
            ? [{ kind: "exact", slug: only, count: 1 }]
            : [{ kind: "choice", slugs: wanted, count: 1 }],
      ],
      note: "",
    },
    spares,
  };
}
