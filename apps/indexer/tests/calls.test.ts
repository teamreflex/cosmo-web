import { describe, expect, it } from "bun:test";
import { executeBatchV7, handleOps } from "../src/abi/erc4337";
import * as ABI_GRAVITY from "../src/abi/gravity";
import {
  matchReveals,
  operationCalls,
  transferabilityUpdates,
} from "../src/calls";
import {
  revealBundleV7,
  revealBundleV8,
  transferabilityBundleV7,
  transferabilityBundleV8,
} from "./fixtures/base-sepolia";

// MODHAUS' test contracts and an operator account per EntryPoint version on Base Sepolia
const OBJEKT = "0x10267cb8322ed0c6ee9931cf4171308e716cc998";
const GRAVITY = "0xad349172b63f35fbbf5a71d533a1bb4228a091bf";
const OPERATOR = "0x8dd0c58a977847e4abdcc1a67906aa6e84ad39c0";
const OPERATOR_V8 = "0x23d69c59ed94ef528e5324504f7adec63821a048";
const OTHER = "0x000000000000000000000000000000000000beef";

const ZERO = `0x${"00".repeat(32)}`;
const TOKEN = 1n;
const POLL = 7n;

function revealed(hash: string, pollId: bigint, revealedVotes: bigint) {
  return {
    hash,
    blockHash: "0xb10c",
    logIndex: 0,
    tokenId: TOKEN,
    pollId,
    revealedVotes,
  };
}

/**
 * reveal(tokenId, pollId, (votedCandidateId, salt)[], offset) calldata, laid
 * out by hand: the array's head points past the four head words.
 */
function reveal(candidates: number[], offset: number) {
  const words = [
    TOKEN,
    POLL,
    0x80,
    offset,
    candidates.length,
    ...candidates.flatMap((candidate) => [candidate, 0]),
  ];

  return (
    ABI_GRAVITY.functions.reveal.selector +
    words.map((word) => word.toString(16).padStart(64, "0")).join("")
  );
}

function batch(calls: { to: string; input: string }[]) {
  return executeBatchV7.encode({
    dest: calls.map((call) => call.to),
    value: [],
    func: calls.map((call) => call.input),
  });
}

describe("matchReveals", () => {
  it("reads a reveal out of a Base Sepolia EntryPoint v0.7 bundle", () => {
    expect(
      matchReveals(
        [revealed("0x0bc9", 1793948975n, 1n)],
        new Map([["0x0bc9", revealBundleV7]]),
        GRAVITY,
      ),
    ).toEqual([
      { tokenId: 1, pollId: 1793948975, candidateId: 1, position: 0 },
    ]);
  });

  it("reads a reveal out of a Base Sepolia EntryPoint v0.8 bundle", () => {
    expect(
      matchReveals(
        [revealed("0xfc2f", 1794540735n, 1n)],
        new Map([["0xfc2f", revealBundleV8]]),
        GRAVITY,
      ),
    ).toEqual([
      { tokenId: 1, pollId: 1794540735, candidateId: 1, position: 0 },
    ]);
  });

  it("reads a reveal sent straight to gravity", () => {
    expect(
      matchReveals(
        [revealed("0xd1", POLL, 2n)],
        new Map([["0xd1", { to: GRAVITY, input: reveal([3, 4], 0) }]]),
        GRAVITY,
      ),
    ).toEqual([
      { tokenId: 1, pollId: 7, candidateId: 3, position: 0 },
      { tokenId: 1, pollId: 7, candidateId: 4, position: 1 },
    ]);
  });

  it("tells two reveals in one transaction apart by their running totals", () => {
    const input = batch([
      { to: GRAVITY, input: reveal([3, 4], 0) },
      { to: GRAVITY, input: reveal([5], 2) },
    ]);

    expect(
      matchReveals(
        [revealed("0xba", POLL, 3n), revealed("0xba", POLL, 2n)],
        new Map([["0xba", { to: OPERATOR, input }]]),
        GRAVITY,
      ),
    ).toEqual([
      { tokenId: 1, pollId: 7, candidateId: 5, position: 2 },
      { tokenId: 1, pollId: 7, candidateId: 3, position: 0 },
      { tokenId: 1, pollId: 7, candidateId: 4, position: 1 },
    ]);
  });

  it("throws on a log whose reveal went to another contract", () => {
    const input = batch([{ to: OTHER, input: reveal([3], 0) }]);

    expect(() =>
      matchReveals(
        [revealed("0xba", POLL, 1n)],
        new Map([["0xba", { to: OPERATOR, input }]]),
        GRAVITY,
      ),
    ).toThrow("no matching reveal call");
  });
});

describe("operationCalls", () => {
  const operation = { sender: OPERATOR, nonce: 8n };

  it("reads a transferability update out of a Base Sepolia v0.7 executeBatch operation", () => {
    const calls = operationCalls(transferabilityBundleV7, operation);

    // the operation also mints through the minter contract
    expect(calls).toHaveLength(2);
    expect(transferabilityUpdates(calls, OBJEKT)).toEqual([
      { tokenId: "911887780", transferable: false },
    ]);
  });

  it("reads a transferability update out of a Base Sepolia v0.8 executeBatch operation", () => {
    const calls = operationCalls(transferabilityBundleV8, {
      sender: OPERATOR_V8,
      nonce: 14n,
    });

    // the operation also mints through the minter contract
    expect(calls).toHaveLength(2);
    expect(transferabilityUpdates(calls, OBJEKT)).toEqual([
      { tokenId: "915408290", transferable: false },
    ]);
  });

  it.each([
    [
      "a bundle not sent to the EntryPoint",
      "not a handleOps bundle",
      { ...transferabilityBundleV7, to: OTHER },
      operation,
    ],
    [
      "an operation missing from the bundle",
      "is not in the bundle",
      transferabilityBundleV7,
      { sender: OPERATOR, nonce: 9n },
    ],
    [
      "an account called through an unknown function",
      "calls its account through 0xdeadbeef",
      {
        to: transferabilityBundleV7.to,
        input: handleOps.encode({
          ops: [
            {
              sender: OPERATOR,
              nonce: 8n,
              initCode: "0x",
              callData: "0xdeadbeef",
              accountGasLimits: ZERO,
              preVerificationGas: 0n,
              gasFees: ZERO,
              paymasterAndData: "0x",
              signature: "0x",
            },
          ],
          beneficiary: OTHER,
        }),
      },
      operation,
    ],
  ])("throws on %s", (_, message, bundle, operation) => {
    expect(() => operationCalls(bundle, operation)).toThrow(message);
  });
});

describe("transferabilityUpdates", () => {
  it("ignores an update sent to another contract", () => {
    const calls = operationCalls(transferabilityBundleV7, {
      sender: OPERATOR,
      nonce: 8n,
    });

    expect(transferabilityUpdates(calls, OTHER)).toEqual([]);
  });
});
