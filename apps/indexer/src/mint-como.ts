import { addr, Addresses } from "@apollo/util";
import * as ABI_COMO from "./abi/como";
import * as ABI_OBJEKT from "./abi/objekt";
import { decodeLog, isEvent, type LogRecord } from "./logs";

/**
 * The COMO minted with each objekt, by the log of the objekt's mint. `logs` are in chain order.
 *
 * An objekt's COMO is minted to its recipient in the same transaction, after the objekt's own
 * Transfer log and before the next objekt's. The same amount is then minted to MODHAUS' community
 * pool, which isn't counted. COMO is also paid out without an objekt, in transactions of its own.
 */
export function readMintComo<Log extends LogRecord>(logs: readonly Log[]) {
  const como = new Map<Log, number>();
  // the latest mint, until its COMO is found
  let mint: { log: Log; to: string } | undefined;

  for (const log of logs) {
    if (log.transactionHash !== mint?.log.transactionHash) {
      mint = undefined;
    }

    if (isEvent(log, [Addresses.OBJEKT], ABI_OBJEKT.events.Transfer)) {
      const { from, to } = decodeLog(log, ABI_OBJEKT.events.Transfer);
      mint = undefined;
      if (addr(from) === Addresses.NULL) {
        mint = { log, to: addr(to) };
        como.set(log, 0);
      }
    } else if (mint && isEvent(log, [Addresses.COMO], ABI_COMO.events.TransferSingle)) {
      const { from, to, value } = decodeLog(log, ABI_COMO.events.TransferSingle);
      if (addr(from) === Addresses.NULL && addr(to) === mint.to) {
        como.set(mint.log, Number(value));
        mint = undefined;
      }
    }
  }

  return como;
}
