import { isDistinct } from "@apollo/util";
import { fitsWant, takesEachOnce, type TradeWant } from "./allocate";
import type { ObjektAttributes } from "./range";

/**
 * Whether the tokens a claimer picked, one list per want row in the
 * listing's order, fit the listing: every row gets exactly its count, no
 * token is used twice, each token fits its row, and a row that takes each
 * collection once (takesEachOnce()) gets no copies. `attributes` holds the
 * indexer values of the submitted tokens.
 */
export function validateAssignment(
  wants: readonly TradeWant[],
  rows: readonly (readonly number[])[],
  attributes: ReadonlyMap<number, ObjektAttributes>,
) {
  if (rows.length !== wants.length) return false;

  const seen = new Set<number>();
  for (const [row, want] of wants.entries()) {
    const tokenIds = rows[row] ?? [];
    if (tokenIds.length !== want.count) return false;
    for (const tokenId of tokenIds) {
      const objekt = attributes.get(tokenId);
      if (
        seen.has(tokenId) ||
        objekt === undefined ||
        !fitsWant(want, objekt)
      ) {
        return false;
      }
      seen.add(tokenId);
    }
    if (
      takesEachOnce(want) &&
      !isDistinct(
        tokenIds.flatMap((tokenId) => attributes.get(tokenId)?.slug ?? []),
      )
    ) {
      return false;
    }
  }
  return true;
}
