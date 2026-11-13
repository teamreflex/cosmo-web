import { addr, Addresses } from "@apollo/util";
import type { BlockData } from "@subsquid/evm-processor";
import { randomUUID } from "crypto";
import * as ABI_COMO from "./abi/como";
import { ENTRY_POINTS, UserOperationEvent } from "./abi/erc4337";
import * as ABI_GRAVITY from "./abi/gravity";
import * as ABI_OBJEKT from "./abi/objekt";
import { Transfer } from "./model";
import type { Fields, Log } from "./processor";

/**
 * Parse incoming blocks.
 */
export function parseBlocks(blocks: BlockData<Fields>[]) {
  const logs = blocks.flatMap((block) => block.logs);

  return {
    // objekt transfers
    transfers: logs
      .map(parseTransferEvent)
      .filter((e) => e !== undefined)
      .map((event) => {
        return new Transfer({
          id: randomUUID(),
          from: event.from,
          to: event.to,
          timestamp: new Date(event.timestamp),
          tokenId: event.tokenId,
          hash: event.hash,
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
      .filter((log) => addr(Addresses.GRAVITY) === addr(log.address))
      .map(parseVote)
      .filter((e) => e !== undefined),

    // gravity reveals, without their candidates
    revealed: logs
      .filter(
        (log) =>
          Addresses.GRAVITY === addr(log.address) &&
          ABI_GRAVITY.events.Revealed.is(log),
      )
      .map(parseRevealed),

    // role grants on the objekt contract
    roleGrants: logs
      .filter(
        (log) =>
          Addresses.OBJEKT === addr(log.address) &&
          ABI_OBJEKT.events.RoleGranted.is(log),
      )
      .map(parseRoleGrant),

    // implementation upgrades of the objekt and gravity contracts
    upgrades: logs
      .filter(
        (log) =>
          UPGRADEABLE.includes(addr(log.address)) &&
          ABI_OBJEKT.events.Upgraded.is(log),
      )
      .map(parseUpgrade),
  };
}

// the proxies whose implementation `src/abi` has to match
const UPGRADEABLE = [Addresses.OBJEKT, Addresses.GRAVITY];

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
export function parseTransferEvent(log: Log): TransferEvent | undefined {
  try {
    if (log.topics[0] === ABI_OBJEKT.events.Transfer.topic) {
      const event = ABI_OBJEKT.events.Transfer.decode(log);
      return {
        hash: log.transactionHash,
        from: addr(event.from),
        to: addr(event.to),
        contract: addr(log.address),
        tokenId: event.tokenId.toString(),
        timestamp: log.block.timestamp,
      };
    }
    return undefined;
  } catch (err) {
    return undefined;
  }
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
export function parseComoBalanceEvents(log: Log): ComoBalanceEvent[] {
  try {
    switch (log.topics[0]) {
      // handle single token transfers
      case ABI_COMO.events.TransferSingle.topic: {
        const event = ABI_COMO.events.TransferSingle.decode(log);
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
        const event = ABI_COMO.events.TransferBatch.decode(log);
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
      // ?
      default:
        return [];
    }
  } catch (err) {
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
export function parseVote(log: Log): VoteEvent | undefined {
  try {
    const event = ABI_GRAVITY.events.Voted.decode(log);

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
  } catch (err) {
    return undefined;
  }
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
  const event = ABI_GRAVITY.events.Revealed.decode(log);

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
 * A call an operator account made, by how it reached the chain: as a user
 * operation in an EntryPoint bundle, or as a transaction sent straight to
 * the objekt contract or to an operator account.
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
function parseOperatorCalls({
  header,
  logs,
  transactions,
}: BlockData<Fields>): OperatorCall[] {
  const calls: { position: [number, number]; call: OperatorCall }[] = [];
  const block = {
    blockHash: header.hash,
    timestamp: header.timestamp,
  };

  for (const log of logs) {
    if (
      !ENTRY_POINTS.includes(addr(log.address)) ||
      !UserOperationEvent.is(log)
    ) {
      continue;
    }

    // a failed user operation changed nothing
    const event = UserOperationEvent.decode(log);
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
    .sort(
      (a, b) => a.position[0] - b.position[0] || a.position[1] - b.position[1],
    )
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
  const event = ABI_OBJEKT.events.RoleGranted.decode(log);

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
  const event = ABI_OBJEKT.events.Upgraded.decode(log);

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
