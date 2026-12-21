import { SERIAL_CUTOFF } from "./cutoff";
import { reservedSerials } from "./reserved";
import { sequentialSerials } from "./sequential";
import type { CollectionObjekts, ObjektSerial, SerialUpdate } from "./types";

/**
 * The serials in one collection that should change: estimates for objekts
 * minted after the cutoff, and any confirmed serial that differs from what is
 * stored. Objekts minted before the cutoff keep their real serial.
 */
export function estimateSerials(
  collection: CollectionObjekts,
  confirmations: ReadonlyMap<number, number>,
  cutoff = SERIAL_CUTOFF,
): SerialUpdate[] {
  const serials =
    collection.kind === "sequential"
      ? sequentialSerials(
          collection.objekts,
          collection.claimBlocks,
          confirmations,
          cutoff,
        )
      : reservedSerials(
          collection.objekts,
          collection.reservations,
          confirmations,
          cutoff,
        );

  return collection.objekts.flatMap((objekt) => {
    const serial = serials.get(objekt.tokenId);
    return serial === undefined || serial === objekt.serial
      ? []
      : [{ tokenId: objekt.tokenId, serial }];
  });
}

/**
 * The serials that should change among a digital collection's objekts above `anchor`, given only
 * those objekts.
 * `anchor` is the objekt just below them and must have a serial. It keeps that serial unless a
 * confirmation says otherwise, and the rest count on from it. That equals estimating the whole
 * collection whenever every serial up to `anchor` is already right, because a digital serial
 * depends only on the objekts below it.
 * Not for a collection with claim blocks, whose positions count every objekt before them.
 */
export function estimateAbove(
  anchor: ObjektSerial,
  objekts: readonly ObjektSerial[],
  confirmations: ReadonlyMap<number, number>,
  cutoff = SERIAL_CUTOFF,
): SerialUpdate[] {
  return estimateSerials(
    { kind: "sequential", objekts: [anchor, ...objekts], claimBlocks: [] },
    new Map(confirmations).set(
      anchor.tokenId,
      confirmations.get(anchor.tokenId) ?? anchor.serial,
    ),
    cutoff,
  );
}
