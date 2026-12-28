import type { Collection, Transfer } from "@apollo/database/indexer/types";

export const transferTypes = ["all", "trade", "sent", "received", "mint", "spin"] as const;
export type TransferType = (typeof transferTypes)[number];

/**
 * Mints and spins have no other user, so a user filter can't apply to them.
 */
export function typeHasCounterparty(type: TransferType) {
  return type !== "mint" && type !== "spin";
}

export const spinOutcomes = ["success", "fail", "pending"] as const;
export type SpinOutcome = (typeof spinOutcomes)[number];

/**
 * A single transfer with the objekt it moved. Serial is null when the objekt
 * row is missing, and 0 for objekts minted after COSMO dropped serials from
 * its metadata.
 */
export type TransferObjekt = {
  transfer: Transfer;
  serial: number | null;
  // whether it is a Reprint Series copy
  isReprint: boolean;
  collection: Collection | null;
};

/**
 * A mint from scanning a physical objekt's QR code.
 */
export function isScan(objekt: TransferObjekt) {
  return objekt.collection?.onOffline === "offline";
}

export type Counterparty = {
  address: string;
  username: string | null;
  // R2 key of their profile picture, null when they have none
  avatar: string | null;
};

/**
 * One row on the trades page. Transfers that belong together are folded into
 * a single row: a spin with its reward, a two-way exchange with one user, a
 * batch sent to (or received from) one user, or mints seconds apart. `id`
 * and `timestamp` are the transfer the row is listed at.
 */
export type TransferRow = { id: string; timestamp: Date } & (
  | {
      kind: "spin";
      spun: TransferObjekt;
      reward: TransferObjekt | null;
      outcome: SpinOutcome;
    }
  | {
      kind: "trade";
      counterparty: Counterparty;
      sent: TransferObjekt[];
      received: TransferObjekt[];
    }
  | {
      kind: "sent" | "received";
      counterparty: Counterparty;
      objekts: TransferObjekt[];
    }
  | {
      kind: "mint";
      objekts: TransferObjekt[];
    }
);

export type TransferResult = {
  results: TransferRow[];
  cursor?: string;
};
