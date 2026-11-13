import { addr } from "@apollo/util";
import {
  ENTRY_POINTS,
  execute,
  executeBatchV7,
  executeBatchV8,
  handleOps,
} from "./abi/erc4337";
import * as ABI_GRAVITY from "./abi/gravity";
import * as ABI_OBJEKT from "./abi/objekt";
import type { RevealedEvent, RevealFunction } from "./parser";

const reveal = ABI_GRAVITY.functions.reveal;
const transferability = ABI_OBJEKT.functions.batchUpdateObjektTransferability;

/**
 * A contract call read out of transaction input: its lowercased target and
 * its calldata.
 */
export type Call = { to: string; input: string };

// what identifies a transaction's calls; `to` is null for a contract creation
export type TransactionInput = { to: string | null; input: string };

/**
 * The calls a SimpleAccount forwards when its input is execute or either
 * version's executeBatch, and undefined for any other input.
 */
export function forwardedCalls(input: string): Call[] | undefined {
  if (execute.is(input)) {
    const { dest, func } = execute.decode(input);
    return [{ to: addr(dest), input: func }];
  }

  if (executeBatchV7.is(input)) {
    const { dest, func } = executeBatchV7.decode(input);
    return dest.flatMap((to, index) => {
      const input = func[index];
      return input === undefined ? [] : [{ to: addr(to), input }];
    });
  }

  if (executeBatchV8.is(input)) {
    return executeBatchV8
      .decode(input)
      .calls.map((call) => ({ to: addr(call.target), input: call.data }));
  }

  return undefined;
}

/**
 * Every call a transaction's input shows it making: the transaction itself,
 * what a SimpleAccount forwards, and for a handleOps bundle what each user
 * operation's account forwards. Says nothing about whether a call succeeded.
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
 * The calls one user operation made its account forward. Throws when they
 * can't be read: the transaction isn't a handleOps bundle sent to an
 * EntryPoint, the operation isn't in it, or the account was called through
 * anything but execute or executeBatch.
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

/**
 * The transferability each batchUpdateObjektTransferability call among
 * `calls` sets, per token and in call order.
 */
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
 * The candidates each Revealed log reveals, read from the reveal call that
 * emitted it. The log has no candidates, only the poll's running total of
 * revealed votes, which always equals its call's offset + data.length: that
 * pins each log to one call of its transaction, so a reverted reveal or
 * another poll's reveal in the same bundle is never applied. Throws on a log
 * without a call, because skipping it leaves its votes without a candidate
 * for good.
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
