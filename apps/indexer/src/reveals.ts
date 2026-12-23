import type { RevealFunction } from "./parser";

/**
 * The votes to load for a poll's reveals: from the first position they cover
 * to the last, in the poll's (block_number, log_index) order.
 */
export function revealSpan(reveals: Pick<RevealFunction, "position">[]) {
  const first = reveals.reduce((min, { position }) => Math.min(min, position), Infinity);
  const last = reveals.reduce((max, { position }) => Math.max(max, position), first);
  return { skip: first, take: last - first + 1 };
}

/**
 * Set the candidate of each vote the reveals name, leaving votes that already
 * have one. `votes` starts at position `skip` of the poll (revealSpan()).
 * Returns the votes it changed.
 */
export function applyReveals<TVote extends { candidateId: number | null }>(
  votes: TVote[],
  skip: number,
  reveals: Pick<RevealFunction, "position" | "candidateId">[],
) {
  const changed: TVote[] = [];
  for (const reveal of reveals) {
    const vote = votes[reveal.position - skip];
    if (vote && vote.candidateId === null) {
      vote.candidateId = reveal.candidateId;
      changed.push(vote);
    }
  }
  return changed;
}
