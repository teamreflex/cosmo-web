import { addr } from "@apollo/util";
import { ENTRY_POINTS, execute, executeBatch, handleOps } from "./abi/erc4337";
import * as ABI_GRAVITY from "./abi/gravity";
import * as ABI_OBJEKT from "./abi/objekt";
import type { RevealedEvent, RevealFunction } from "./parser";

const reveal = ABI_GRAVITY.functions.reveal;
const transferability = ABI_OBJEKT.functions.batchUpdateObjektTransferability;

// a contract call read out of transaction input: its lowercased target and its calldata
type Call = { to: string; input: string };

// what identifies a transaction's calls; `to` is null for a contract creation
type TransactionInput = { to: string | null; input: string };

// the calls a SimpleAccount forwards, or undefined when its input isn't execute or executeBatch
function forwardedCalls(input: string): Call[] | undefined {
  if (execute.is(input)) {
    const { dest, func } = execute.decode(input);
    return [{ to: addr(dest), input: func }];
  }

  if (executeBatch.is(input)) {
    return executeBatch
      .decode(input)
      .calls.map((call) => ({ to: addr(call.target), input: call.data }));
  }

  return undefined;
}

/**
 * Every call a transaction's input shows it making: itself, what a SimpleAccount forwards, and
 * what each user operation of a handleOps bundle forwards.
 * Says nothing about whether a call succeeded.
 */
export function transactionCalls(tx: TransactionInput): Call[] {
  if (tx.to === null) {
    return [];
  }

  if (handleOps.is(tx.input)) {
    return handleOps
      .decode(tx.input)
      .ops.flatMap((op) => forwardedCalls(op.callData) ?? []);
  }

  return [
    { to: addr(tx.to), input: tx.input },
    ...(forwardedCalls(tx.input) ?? []),
  ];
}

/**
 * The calls one user operation made its account forward.
 * Throws when they can't be read, because one of them may be a transferability update.
 */
export function operationCalls(
  bundle: TransactionInput | undefined,
  operation: { sender: string; nonce: bigint },
): Call[] {
  if (
    bundle?.to == null ||
    !ENTRY_POINTS.includes(addr(bundle.to)) ||
    !handleOps.is(bundle.input)
  ) {
    throw new Error("not a handleOps bundle sent to the EntryPoint");
  }

  // the EntryPoint runs a sender's nonce once, so the pair names one operation
  const op = handleOps
    .decode(bundle.input)
    .ops.find(
      (op) =>
        addr(op.sender) === operation.sender && op.nonce === operation.nonce,
    );
  if (op === undefined) {
    throw new Error(
      `user operation ${operation.sender}:${operation.nonce} is not in the bundle`,
    );
  }

  const calls = forwardedCalls(op.callData);
  if (calls === undefined) {
    throw new Error(
      `user operation ${operation.sender}:${operation.nonce} calls its account through ${op.callData.slice(0, 10)}`,
    );
  }
  return calls;
}

// what each batchUpdateObjektTransferability call among `calls` sets, per token in call order
export function transferabilityUpdates(calls: Call[], objekt: string) {
  return calls
    .filter((call) => call.to === objekt && transferability.is(call.input))
    .flatMap((call) => {
      const { tokenIds, transferable } = transferability.decode(call.input);
      return tokenIds.map((tokenId) => ({
        tokenId: tokenId.toString(),
        transferable,
      }));
    });
}

/**
 * The candidates each Revealed log reveals, read from the reveal call that emitted it.
 * A log's running total of revealed votes equals its call's offset + data.length, which pins it
 * to one call: a reverted reveal or another poll's reveal in the same bundle is never applied.
 * Throws on a log without a call, because skipping it leaves its votes without a candidate.
 */
export function matchReveals(
  revealed: RevealedEvent[],
  transactions: ReadonlyMap<string, TransactionInput>,
  gravity: string,
): RevealFunction[] {
  // per transaction, the reveal calls no log has claimed yet
  const unclaimed = new Map<string, ReturnType<typeof reveal.decode>[]>();

  return revealed.flatMap((event) => {
    let calls = unclaimed.get(event.hash);
    if (calls === undefined) {
      const tx = transactions.get(event.hash);
      calls = (tx === undefined ? [] : transactionCalls(tx))
        .filter((call) => call.to === gravity && reveal.is(call.input))
        .map((call) => reveal.decode(call.input));
      unclaimed.set(event.hash, calls);
    }

    const index = calls.findIndex(
      (call) =>
        call.tokenId === event.tokenId &&
        call.pollId === event.pollId &&
        call.offset + BigInt(call.data.length) === event.revealedVotes,
    );
    const [call] = index === -1 ? [] : calls.splice(index, 1);
    if (call === undefined) {
      throw new Error(
        `Revealed log ${event.hash}#${event.logIndex} (token ${event.tokenId}, poll ${event.pollId}, ${event.revealedVotes} revealed) has no matching reveal call`,
      );
    }

    return call.data.map((data, position) => ({
      tokenId: Number(event.tokenId),
      pollId: Number(event.pollId),
      candidateId: Number(data.votedCandidateId),
      position: Number(call.offset) + position,
    }));
  });
}
