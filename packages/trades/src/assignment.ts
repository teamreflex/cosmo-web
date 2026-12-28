import { fitsWant, type TradeWant, type WantedCopy } from "./allocate";

/**
 * Whether the tokens a claimer picked, one list per want row in the
 * listing's order, fit the listing: every row gets exactly its count, no
 * token is used twice, and each token fits its row. `copies` holds the
 * submitted tokens as the indexer has them.
 */
export function validateAssignment(
  wants: readonly TradeWant[],
  rows: readonly (readonly number[])[],
  copies: ReadonlyMap<number, WantedCopy>,
) {
  if (rows.length !== wants.length) return false;

  const seen = new Set<number>();
  for (const [row, want] of wants.entries()) {
    const tokenIds = rows[row] ?? [];
    if (tokenIds.length !== want.count) return false;
    for (const tokenId of tokenIds) {
      const objekt = copies.get(tokenId);
      if (seen.has(tokenId) || objekt === undefined || !fitsWant(want, objekt)) {
        return false;
      }
      seen.add(tokenId);
    }
  }
  return true;
}
