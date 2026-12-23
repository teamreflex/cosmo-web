import { describe, expect, it } from "bun:test";
import { applyReveals, revealSpan } from "../src/reveals";

// a poll's votes in order, the first `revealed` of them already revealed as candidate 9
function poll(size: number, revealed = 0) {
  return Array.from({ length: size }, (_, position) => ({
    position,
    candidateId: position < revealed ? 9 : null,
  }));
}

function candidates(votes: { candidateId: number | null }[]) {
  return votes.map(({ candidateId }) => candidateId);
}

describe("reveals", () => {
  it("land on the votes at their positions, skipping a gap between two calls", () => {
    const votes = poll(8, 2);
    const reveals = [
      { position: 5, candidateId: 1 },
      { position: 6, candidateId: 2 },
      { position: 2, candidateId: 3 },
    ];
    const { skip, take } = revealSpan(reveals);
    applyReveals(votes.slice(skip, skip + take), skip, reveals);

    expect({ skip, take }).toEqual({ skip: 2, take: 5 });
    expect(candidates(votes)).toEqual([9, 9, 3, null, null, 1, 2, null]);
  });

  it("leave a vote that is already revealed", () => {
    const votes = poll(2, 1);
    const changed = applyReveals(votes, 0, [
      { position: 0, candidateId: 1 },
      { position: 1, candidateId: 2 },
    ]);

    expect(candidates(votes)).toEqual([9, 2]);
    expect(changed.map(({ position }) => position)).toEqual([1]);
  });
});
