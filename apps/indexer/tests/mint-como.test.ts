import { describe, expect, it } from "bun:test";
import type { LogRecord } from "../src/logs";
import { readMintComo } from "../src/mint-como";
import { gridReward, mixedMints, spinRewards } from "./fixtures/mint-receipts";

/**
 * Each mint's COMO by token id, the last indexed field of an objekt's Transfer log.
 */
function comoByToken(logs: LogRecord[]) {
  return Object.fromEntries(
    [...readMintComo(logs)].map(([log, como]) => [Number(log.topics[3]), como]),
  );
}

describe("readMintComo", () => {
  it("reads a mint without a COMO log as 0", () => {
    expect(comoByToken(spinRewards)).toEqual({ 32766542: 0, 32766543: 0 });
  });

  it("gives each mint of a transaction its own amount", () => {
    expect(comoByToken(mixedMints)).toEqual({
      32766270: 0,
      32766271: 0,
      32766272: 1,
      32766273: 0,
    });
  });

  it("counts a grid reward's COMO once, without the community pool's", () => {
    expect(comoByToken(gridReward)).toEqual({ 32765253: 1 });
  });

  it("leaves out COMO paid to the same account in a later transaction", () => {
    const paidLater = gridReward.map((log, index) =>
      index < 2 ? log : { ...log, transactionHash: "0xc030" },
    );
    expect(comoByToken(paidLater)).toEqual({ 32765253: 0 });
  });
});
