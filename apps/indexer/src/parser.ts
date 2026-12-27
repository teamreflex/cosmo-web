import { addr, Addresses } from "@apollo/util";
import type { BlockData } from "@subsquid/evm-processor";
import { randomUUID } from "crypto";
import * as ABI_COMO from "./abi/como";
import { ENTRY_POINTS, UserOperationEvent } from "./abi/erc4337";
import * as ABI_GRAVITY from "./abi/gravity";
import * as ABI_OBJEKT from "./abi/objekt";
import { decodeLog, isEvent } from "./logs";
import { readMintComo } from "./mint-como";
import { Transfer } from "./model";
import { type Fields, type Log, UPGRADEABLE } from "./processor";

/**
 * Parse incoming blocks.
 */
export function parseBlocks(blocks: BlockData<Fields>[]) {
  const logs = blocks.flatMap((block) => block.logs);
  const mintComo = readMintComo(logs);

  return {
    // objekt transfers
    transfers: logs
      .filter((log) => isEvent(log, [Addresses.OBJEKT], ABI_OBJEKT.events.Transfer))
      .map((log) => {
        const event = parseTransferEvent(log);
        return new Transfer({
          id: randomUUID(),
          from: event.from,
          to: event.to,
          timestamp: new Date(event.timestamp),
          tokenId: event.tokenId,
          hash: event.hash,
          como: mintComo.get(log) ?? null,
        });
      }),

    // operator calls, which may update objekt transferability
    operatorCalls: blocks.flatMap(parseOperatorCalls),

    // como balance updates
    comoBalanceUpdates: logs
      .filter((log) => addr(Addresses.COMO) === addr(log.address))
      .flatMap(parseComoBalanceEvents),

    // vote creations
    votes: logs
      .filter((log) => isEvent(log, [Addresses.GRAVITY], ABI_GRAVITY.events.Voted))
      .map(parseVote),

    // gravity reveals, without their candidates
    revealed: logs
      .filter((log) => isEvent(log, [Addresses.GRAVITY], ABI_GRAVITY.events.Revealed))
      .map(parseRevealed),
  };
}

/**
 * Parse the logs that say a contract or who may call it changed.
 */
export function parseContractChanges(blocks: BlockData<Fields>[]) {
  const logs = blocks.flatMap((block) => block.logs);

  return {
    // role grants on the objekt contract
    roleGrants: logs
      .filter((log) => isEvent(log, [Addresses.OBJEKT], ABI_OBJEKT.events.RoleGranted))
      .map(parseRoleGrant),

    // implementation upgrades
    upgrades: logs
      .filter((log) => isEvent(log, UPGRADEABLE, ABI_OBJEKT.events.Upgraded))
      .map(parseUpgrade),
  };
}

export type TransferEvent = {
  hash: string;
  contract: string;
  from: string;
  to: string;
  tokenId: string;
  timestamp: number;
};

/**
 * Parse a log into a Transfer.
 */
function parseTransferEvent(log: Log): TransferEvent {
  const event = decodeLog(log, ABI_OBJEKT.events.Transfer);

  return {
    hash: log.transactionHash,
    from: addr(event.from),
    to: addr(event.to),
    contract: addr(log.address),
    tokenId: event.tokenId.toString(),
    timestamp: log.block.timestamp,
  };
}

export type ComoBalanceEvent = {
  hash: string;
  tokenId: number;
  from: string;
  to: string;
  value: bigint;
  timestamp: number;
};

/**
 * Parse a log into ComoBalanceEvents.
 */
function parseComoBalanceEvents(log: Log): ComoBalanceEvent[] {
  switch (log.topics[0]) {
    // handle single token transfers
    case ABI_COMO.events.TransferSingle.topic: {
      const event = decodeLog(log, ABI_COMO.events.TransferSingle);
      return [
        {
          hash: log.transactionHash,
          from: addr(event.from),
          to: addr(event.to),
          tokenId: Number(event.id),
          value: event.value,
          timestamp: log.block.timestamp,
        },
      ];
    }
    // handle batch token transfers
    case ABI_COMO.events.TransferBatch.topic: {
      const event = decodeLog(log, ABI_COMO.events.TransferBatch);
      const events: ComoBalanceEvent[] = [];

      for (let i = 0; i < event.ids.length; i++) {
        const value = event.values[i];
        if (!value) {
          continue;
        }

        events.push({
          hash: log.transactionHash,
          from: addr(event.from),
          to: addr(event.to),
          tokenId: Number(event.ids[i]),
          value,
          timestamp: log.block.timestamp,
        });
      }
      return events;
    }
    // an upgrade, which parseContractChanges reads
    default:
      return [];
  }
}

export type VoteEvent = {
  hash: string;
  id: string;
  from: string;
  timestamp: number;
  tokenId: number;
  pollId: number;
  tokenAmount: bigint;
  blockNumber: number;
  logIndex: number;
};

/**
 * Parse a log into a vote.
 */
function parseVote(log: Log): VoteEvent {
  const event = decodeLog(log, ABI_GRAVITY.events.Voted);

  return {
    hash: log.transactionHash,
    id: log.id,
    from: addr(event.voter),
    timestamp: log.block.timestamp,
    tokenId: Number(event.tokenId),
    pollId: Number(event.pollId),
    tokenAmount: event.tokenAmount,
    blockNumber: log.block.height,
    logIndex: log.logIndex,
  };
}

export type RevealFunction = {
  tokenId: number;
  pollId: number;
  candidateId: number;
  position: number;
};

export type RevealedEvent = {
  hash: string;
  blockHash: string;
  logIndex: number;
  tokenId: bigint;
  pollId: bigint;
  // the poll's running total of revealed votes once this reveal is applied
  revealedVotes: bigint;
};

/**
 * Parse a Revealed log.
 */
function parseRevealed(log: Log): RevealedEvent {
  const event = decodeLog(log, ABI_GRAVITY.events.Revealed);

  return {
    hash: log.transactionHash,
    blockHash: log.block.hash,
    logIndex: log.logIndex,
    tokenId: event.tokenId,
    pollId: event.pollId,
    revealedVotes: event.revealedVotes,
  };
}

/**
 * A call an operator account made, by how it reached the chain: `bundled` as a user operation in
 * an EntryPoint bundle, `direct` as a transaction to the objekt contract or an operator account.
 */
export type OperatorCall = {
  hash: string;
  blockHash: string;
  timestamp: number;
} & (
  | { route: "bundled"; sender: string; nonce: bigint }
  | { route: "direct"; to: string; input: string }
);

/**
 * Parse a block's operator calls, in the order the chain ran them.
 */
function parseOperatorCalls({ header, logs, transactions }: BlockData<Fields>): OperatorCall[] {
  const calls: { position: [number, number]; call: OperatorCall }[] = [];
  const block = {
    blockHash: header.hash,
    timestamp: header.timestamp,
  };

  for (const log of logs) {
    if (!isEvent(log, ENTRY_POINTS, UserOperationEvent)) {
      continue;
    }

    // a failed user operation changed nothing
    const event = decodeLog(log, UserOperationEvent);
    if (event.success) {
      calls.push({
        position: [log.transactionIndex, log.logIndex],
        call: {
          ...block,
          route: "bundled",
          hash: log.transactionHash,
          sender: addr(event.sender),
          nonce: event.nonce,
        },
      });
    }
  }

  for (const tx of transactions) {
    if (tx.to) {
      calls.push({
        position: [tx.transactionIndex, 0],
        call: {
          ...block,
          route: "direct",
          hash: tx.hash,
          to: addr(tx.to),
          input: tx.input,
        },
      });
    }
  }

  return calls
    .sort((a, b) => a.position[0] - b.position[0] || a.position[1] - b.position[1])
    .map(({ call }) => call);
}

export type RoleGrant = {
  hash: string;
  role: string;
  account: string;
};

/**
 * Parse a RoleGranted log.
 */
function parseRoleGrant(log: Log): RoleGrant {
  const event = decodeLog(log, ABI_OBJEKT.events.RoleGranted);

  return {
    hash: log.transactionHash,
    role: event.role,
    account: addr(event.account),
  };
}

export type Upgrade = {
  hash: string;
  contract: string;
  implementation: string;
};

/**
 * Parse an Upgraded log.
 */
function parseUpgrade(log: Log): Upgrade {
  const event = decodeLog(log, ABI_OBJEKT.events.Upgraded);

  return {
    hash: log.transactionHash,
    contract: addr(log.address),
    implementation: addr(event.implementation),
  };
}

export type TransferabilityUpdate = {
  tokenId: string;
  transferable: boolean;
  hash: string;
  timestamp: number;
};
