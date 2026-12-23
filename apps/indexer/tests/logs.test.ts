import { describe, expect, it } from "bun:test";
import * as ABI_OBJEKT from "../src/abi/objekt";
import { decodeLog, isEvent, LogDecodingError } from "../src/logs";
import { block } from "./fixtures/base-mainnet";

const { Transfer } = ABI_OBJEKT.events;

/**
 * A USDC Transfer has the topic0 of an objekt Transfer but one topic fewer, because its amount
 * isn't indexed. An objekt contract that stopped indexing the token id would log the same shape.
 */
const reindexed = {
  address: block.logs[0].address,
  topics: [...block.logs[0].topics],
  data: `0x${"00".repeat(32)}`,
  transactionHash: "0xb10c",
  logIndex: 0,
};

describe("isEvent", () => {
  it("picks a log whose indexed fields don't match the ABI", () => {
    expect(isEvent(reindexed, [reindexed.address], Transfer)).toBe(true);
  });

  it("leaves out the same event from another contract", () => {
    expect(isEvent(reindexed, [block.logs[1].address], Transfer)).toBe(false);
  });
});

describe("decodeLog", () => {
  it("throws on a log the ABI doesn't match", () => {
    expect(() => decodeLog(reindexed, Transfer)).toThrow(LogDecodingError);
  });
});
