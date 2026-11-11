import { describe, expect, it } from "bun:test";
import { possibleRequests } from "../src/log-check";
import { block } from "./fixtures/base-mainnet";

// neither is logged in the block
const ABSENT_ADDRESS = "0x10267cb8322ed0c6ee9931cf4171308e716cc998";
const ABSENT_TOPIC =
  "0xa02957988806bd9d30dcd2845b047aa4f45bede519fbd15ebafe428505b0900f";

// a USDC Transfer: topic1 is the sender, topic2 the receiver
const transfer = block.logs[0];

describe("possibleRequests", () => {
  it("keeps a request for every log a Base mainnet block holds", () => {
    const requests = block.logs.map(({ address, topics }) => ({
      address: [address],
      topic0: [topics[0]],
    }));

    expect(possibleRequests(block.logsBloom, requests)).toEqual(requests);
  });

  it("keeps a request that names a log's later topics", () => {
    const request = {
      address: [transfer.address],
      topic0: [transfer.topics[0]],
      topic1: [transfer.topics[1]],
      topic2: [transfer.topics[2]],
    };

    expect(possibleRequests(block.logsBloom, [request])).toEqual([request]);
  });

  it.each([
    [
      "an address the block has no log from",
      { address: [ABSENT_ADDRESS], topic0: [transfer.topics[0]] },
    ],
    [
      "a topic the block doesn't carry",
      {
        address: [transfer.address],
        topic0: [transfer.topics[0]],
        topic1: [ABSENT_TOPIC],
      },
    ],
    [
      "a position that lists no topic at all",
      {
        address: [transfer.address],
        topic0: [transfer.topics[0]],
        topic2: [],
      },
    ],
  ])("rules out %s", (_, request) => {
    expect(possibleRequests(block.logsBloom, [request])).toEqual([]);
  });

  it("needs only one of the values listed at a position", () => {
    const request = {
      address: [ABSENT_ADDRESS, transfer.address],
      topic0: [ABSENT_TOPIC, transfer.topics[0]],
    };

    expect(possibleRequests(block.logsBloom, [request])).toEqual([request]);
  });
});
