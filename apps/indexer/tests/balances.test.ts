import { Addresses } from "@apollo/util";
import { describe, expect, it } from "bun:test";
import { applyTransfer } from "../src/balances";
import type { ComoBalance } from "../src/model";

const ALICE = "0x00000000000000000000000000000000000a11ce";
const BOB = "0x0000000000000000000000000000000000000b0b";

function transfer(from: string, to: string, value: bigint) {
  return { hash: "0x", tokenId: 1, from, to, value, timestamp: 0 };
}

function amounts(balances: Map<string, ComoBalance>) {
  return Object.fromEntries([...balances.values()].map(({ owner, amount }) => [owner, amount]));
}

describe("applyTransfer", () => {
  it("carries a balance from one transfer to the next, leaving out system addresses", () => {
    const balances = new Map<string, ComoBalance>();
    applyTransfer(balances, transfer(Addresses.NULL, ALICE, 5n));
    applyTransfer(balances, transfer(ALICE, BOB, 2n));

    expect(amounts(balances)).toEqual({ [ALICE]: 3n, [BOB]: 2n });
  });

  it("leaves a balance alone when its owner sends to themselves", () => {
    const balances = new Map<string, ComoBalance>();
    applyTransfer(balances, transfer(Addresses.NULL, ALICE, 5n));
    applyTransfer(balances, transfer(ALICE, ALICE, 5n));

    expect(amounts(balances)).toEqual({ [ALICE]: 5n });
  });
});
