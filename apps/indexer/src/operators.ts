import { Addresses } from "@apollo/util";
import type { Store } from "@subsquid/typeorm-store";
import * as z from "zod";
import {
  matchReveals,
  operationCalls,
  transactionCalls,
  transferabilityUpdates,
} from "./calls";
import { fatal, settleAll } from "./errors";
import type {
  OperatorCall,
  RevealedEvent,
  RevealFunction,
  RoleGrant,
  TransferabilityUpdate,
  Upgrade,
} from "./parser";
import {
  OPERATOR_ROLE,
  OPERATORS,
  type ProcessorContext,
  REVIEWED_IMPLEMENTATIONS,
} from "./processor";

const TransactionResult = z.object({
  blockHash: z.string(),
  to: z.string().nullable(),
  input: z.string(),
});

const ReceiptResult = z.object({
  blockHash: z.string(),
  status: z.string(),
});

/**
 * Stop on an operator grant or an implementation upgrade nobody has reviewed, because a new
 * operator's calls and an upgrade's new interface are invisible until the code names them.
 * Both land before their first use, so stopping here loses nothing.
 */
export async function assertContractsReviewed(
  ctx: ProcessorContext<Store>,
  roleGrants: RoleGrant[],
  upgrades: Upgrade[],
) {
  const operators = roleGrants.filter(
    (grant) =>
      grant.role === OPERATOR_ROLE && !OPERATORS.includes(grant.account),
  );
  if (operators.length > 0) {
    ctx.log.error(
      `OPERATOR_ROLE granted to accounts missing from OPERATORS: ${operators.map((grant) => grant.account).join(", ")}`,
    );
    throw await fatal(new Error("unknown operator granted"), {
      fingerprint: "indexer-unknown-operator",
      tag: "operator",
      extra: { grants: operators },
    });
  }

  const unreviewed = upgrades.filter(
    (upgrade) => !REVIEWED_IMPLEMENTATIONS.includes(upgrade.implementation),
  );
  if (unreviewed.length > 0) {
    ctx.log.error(
      `Contracts upgraded to implementations missing from REVIEWED_IMPLEMENTATIONS: ${unreviewed.map((upgrade) => `${upgrade.contract} to ${upgrade.implementation}`).join(", ")}`,
    );
    throw await fatal(new Error("contract upgraded"), {
      fingerprint: "indexer-contract-upgraded",
      tag: "upgrade",
      extra: { upgrades: unreviewed },
    });
  }
}

// the candidates the batch's Revealed logs reveal, read from their transactions' input
export async function readReveals(
  ctx: ProcessorContext<Store>,
  revealed: RevealedEvent[],
): Promise<RevealFunction[]> {
  const transactions = await fetchByHash(
    ctx,
    "eth_getTransactionByHash",
    TransactionResult,
    revealed,
  );

  try {
    return matchReveals(revealed, transactions, Addresses.GRAVITY);
  } catch (cause) {
    ctx.log.error(
      `Unable to read the reveals of transactions ${hashes(revealed).join(", ")}`,
    );
    throw await fatal(new Error("reveal decoding failed", { cause }), {
      fingerprint: "indexer-reveal-decoding-failed",
      tag: "reveal",
      extra: { transactions: hashes(revealed) },
    });
  }
}

/**
 * The transferability updates among the batch's operator calls, in chain order.
 * A bundled call's UserOperationEvent already says it succeeded.
 * A direct call needs its receipt, because anyone can send a reverting one.
 */
export async function readTransferabilityUpdates(
  ctx: ProcessorContext<Store>,
  operatorCalls: OperatorCall[],
): Promise<TransferabilityUpdate[]> {
  const bundles = await fetchByHash(
    ctx,
    "eth_getTransactionByHash",
    TransactionResult,
    operatorCalls.filter((call) => call.route === "bundled"),
  );
  const receipts = await fetchByHash(
    ctx,
    "eth_getTransactionReceipt",
    ReceiptResult,
    operatorCalls.filter((call) => call.route === "direct"),
  );

  try {
    return operatorCalls.flatMap((call) => {
      const calls =
        call.route === "bundled"
          ? operationCalls(bundles.get(call.hash), call)
          : receipts.get(call.hash)?.status === "0x1"
            ? transactionCalls(call)
            : [];

      return transferabilityUpdates(calls, Addresses.OBJEKT).map((update) => ({
        ...update,
        hash: call.hash,
        timestamp: call.timestamp,
      }));
    });
  } catch (cause) {
    ctx.log.error(
      `Unable to read the operator calls of transactions ${hashes(operatorCalls).join(", ")}`,
    );
    throw await fatal(new Error("operator call decoding failed", { cause }), {
      fingerprint: "indexer-operator-call-decoding-failed",
      tag: "operator-call",
      extra: { transactions: hashes(operatorCalls) },
    });
  }
}

function hashes(items: { hash: string }[]) {
  return Array.from(new Set(items.map((item) => item.hash)));
}

/**
 * Fetch a transaction or receipt for each hash, once.
 * A result from another block than the batch saw it in fails, so a hot block is never answered
 * from another fork.
 */
async function fetchByHash<Result extends { blockHash: string }>(
  ctx: ProcessorContext<Store>,
  method: "eth_getTransactionByHash" | "eth_getTransactionReceipt",
  schema: z.ZodType<Result>,
  wanted: { hash: string; blockHash: string }[],
) {
  const blocks = new Map(wanted.map((item) => [item.hash, item.blockHash]));
  const { fulfilled, failed, failure } = await settleAll(
    Array.from(blocks),
    async ([hash, blockHash]) => {
      const result = schema.parse(await ctx._chain.client.call(method, [hash]));
      if (result.blockHash !== blockHash) {
        throw new Error(`${hash} is in block ${result.blockHash}`);
      }
      return result;
    },
  );
  const failedHashes = failed.map(([hash]) => hash);

  // fail hard on any fetch failure so no reveal or update is lost
  if (failedHashes.length > 0) {
    ctx.log.error(
      `Unable to fetch ${failedHashes.length}/${blocks.size} transactions with ${method}: ${failedHashes.join(", ")}`,
    );
    throw await fatal(
      new Error("transaction fetch failed", { cause: failure }),
      {
        fingerprint: "indexer-transaction-fetch-failed",
        tag: "transaction",
        extra: { method, failedHashes, total: blocks.size },
      },
    );
  }

  return new Map(fulfilled.map(({ item: [hash], value }) => [hash, value]));
}
