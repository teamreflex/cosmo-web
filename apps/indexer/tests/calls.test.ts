import { Addresses } from "@apollo/util";
import { describe, expect, it } from "bun:test";
import { executeBatch, handleOps } from "../src/abi/erc4337";
import * as ABI_GRAVITY from "../src/abi/gravity";
import {
  matchReveals,
  operationCalls,
  transferabilityUpdates,
} from "../src/calls";
import {
  executeRevealBundle,
  executeTransferabilityBundle,
} from "./fixtures/base-mainnet";
import {
  batchRevealBundle,
  batchTransferabilityBundle,
} from "./fixtures/base-sepolia";

// MODHAUS' test contracts and operator account on Base Sepolia
const SEPOLIA_OBJEKT = "0x10267cb8322ed0c6ee9931cf4171308e716cc998";
const SEPOLIA_GRAVITY = "0xad349172b63f35fbbf5a71d533a1bb4228a091bf";
const SEPOLIA_OPERATOR = "0x23d69c59ed94ef528e5324504f7adec63821a048";

// the operator accounts on Base mainnet
const OBJEKT_OPERATOR = "0xdce2a0d3cd94165c5f3f55d6f9e3d3737cda8741";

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
  return executeBatch.encode({
    calls: calls.map((call) => ({
      target: call.to,
      value: 0n,
      data: call.input,
    })),
  });
}

describe("matchReveals", () => {
  it("reads a reveal out of a Base mainnet execute operation", () => {
    expect(
      matchReveals(
        [{ ...revealed("0x12d0", 302n, 4n), tokenId: 2n }],
        new Map([["0x12d0", executeRevealBundle]]),
        Addresses.GRAVITY,
      ),
    ).toEqual([
      { tokenId: 2, pollId: 302, candidateId: 2, position: 0 },
      { tokenId: 2, pollId: 302, candidateId: 0, position: 1 },
      { tokenId: 2, pollId: 302, candidateId: 1, position: 2 },
      { tokenId: 2, pollId: 302, candidateId: 1, position: 3 },
    ]);
  });

  it("reads a reveal out of a Base Sepolia executeBatch operation", () => {
    expect(
      matchReveals(
        [revealed("0xfc2f", 1794540735n, 1n)],
        new Map([["0xfc2f", batchRevealBundle]]),
        SEPOLIA_GRAVITY,
      ),
    ).toEqual([
      { tokenId: 1, pollId: 1794540735, candidateId: 1, position: 0 },
    ]);
  });

  it("reads a reveal sent straight to gravity", () => {
    expect(
      matchReveals(
        [revealed("0xd1", POLL, 2n)],
        new Map([["0xd1", { to: SEPOLIA_GRAVITY, input: reveal([3, 4], 0) }]]),
        SEPOLIA_GRAVITY,
      ),
    ).toEqual([
      { tokenId: 1, pollId: 7, candidateId: 3, position: 0 },
      { tokenId: 1, pollId: 7, candidateId: 4, position: 1 },
    ]);
  });

  it("tells two reveals in one transaction apart by their running totals", () => {
    const input = batch([
      { to: SEPOLIA_GRAVITY, input: reveal([3, 4], 0) },
      { to: SEPOLIA_GRAVITY, input: reveal([5], 2) },
    ]);

    expect(
      matchReveals(
        [revealed("0xba", POLL, 3n), revealed("0xba", POLL, 2n)],
        new Map([["0xba", { to: SEPOLIA_OPERATOR, input }]]),
        SEPOLIA_GRAVITY,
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
        new Map([["0xba", { to: SEPOLIA_OPERATOR, input }]]),
        SEPOLIA_GRAVITY,
      ),
    ).toThrow("no matching reveal call");
  });
});

describe("operationCalls", () => {
  const operation = { sender: OBJEKT_OPERATOR, nonce: 0n };

  it("reads a transferability update out of a Base mainnet execute operation", () => {
    const calls = operationCalls(executeTransferabilityBundle, operation);

    expect(calls).toHaveLength(1);
    expect(transferabilityUpdates(calls, Addresses.OBJEKT)).toEqual([
      { tokenId: "9438974", transferable: false },
      { tokenId: "9438979", transferable: false },
      { tokenId: "9438992", transferable: false },
      { tokenId: "9438996", transferable: false },
    ]);
  });

  it("reads a transferability update out of a Base Sepolia executeBatch operation", () => {
    const calls = operationCalls(batchTransferabilityBundle, {
      sender: SEPOLIA_OPERATOR,
      nonce: 14n,
    });

    // the operation also mints through the minter contract
    expect(calls).toHaveLength(2);
    expect(transferabilityUpdates(calls, SEPOLIA_OBJEKT)).toEqual([
      { tokenId: "915408290", transferable: false },
    ]);
  });

  it.each([
    [
      "a bundle not sent to the EntryPoint",
      "not a handleOps bundle",
      { ...executeTransferabilityBundle, to: OTHER },
      operation,
    ],
    [
      "an operation missing from the bundle",
      "is not in the bundle",
      executeTransferabilityBundle,
      { sender: OBJEKT_OPERATOR, nonce: 1n },
    ],
    [
      "an account called through an unknown function",
      "calls its account through 0xdeadbeef",
      {
        to: executeTransferabilityBundle.to,
        input: handleOps.encode({
          ops: [
            {
              sender: OBJEKT_OPERATOR,
              nonce: 0n,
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
    const calls = operationCalls(executeTransferabilityBundle, {
      sender: OBJEKT_OPERATOR,
      nonce: 0n,
    });

    expect(transferabilityUpdates(calls, OTHER)).toEqual([]);
  });
});
