import { Addresses, type Chain } from "@apollo/util";
import {
  type BlockHeader,
  type DataHandlerContext,
  EvmBatchProcessor,
  type EvmBatchProcessorFields,
  type Log as _Log,
} from "@subsquid/evm-processor";
import * as ABI_COMO from "./abi/como";
import {
  ENTRY_POINTS,
  execute,
  executeBatch,
  UserOperationEvent,
} from "./abi/erc4337";
import * as ABI_GRAVITY from "./abi/gravity";
import * as ABI_OBJEKT from "./abi/objekt";
import { env } from "./env";
import type { LogRequest } from "./log-check";

/**
 * The first Base block after MODHAUS' bulk re-mint, so its mints never reach `objekt`.
 * Everything below it was carried over from the Abstract index by one-off migration scripts.
 */
const COSMO_START_BLOCK = 67373256;

// the chain the contracts below are on, stored on every vote
export const CHAIN: Chain = "base";

// keccak256("OPERATOR_ROLE"): who may call batchUpdateObjektTransferability on the objekt contract
export const OPERATOR_ROLE =
  "0x97667070c54ef182b0f5858b034beac1b6f3089aa2d3188bb1e8929f4fa9b929";

/**
 * Every account holding OPERATOR_ROLE on the objekt contract, lowercased.
 * An account missing here has its transferability updates dropped silently, so a grant to one
 * stops the indexer. Holders granted below COSMO_START_BLOCK were read from the contract's logs.
 */
export const OPERATORS: readonly string[] = [
  "0xdce2a0d3cd94165c5f3f55d6f9e3d3737cda8741",
];

/**
 * Implementations the UPGRADEABLE proxies were upgraded to after COSMO_START_BLOCK, lowercased.
 * Add one once `src/abi` and the parser are checked against it: any other stops the indexer.
 */
export const REVIEWED_IMPLEMENTATIONS: readonly string[] = [];

// the proxies whose implementation `src/abi` has to match
export const UPGRADEABLE: readonly string[] = [
  Addresses.OBJEKT,
  Addresses.GRAVITY,
];

// oxlint-disable-next-line no-console -- startup banner logs before the squid logger exists
console.log(
  `[processor] Starting processor with objekts ${env.ENABLE_OBJEKTS} and gravity ${env.ENABLE_GRAVITY}`,
);

/**
 * The client retries HTTP errors and exits on a JSON-RPC error, so both settings keep eRPC's
 * failures on the HTTP side: eRPC answers a rate-limited batch with 200 but a lone request with
 * 429, and its own 30s timeout is a JSON-RPC error the client has to beat.
 */
const processor = new EvmBatchProcessor()
  .setRpcEndpoint({
    url: env.RPC_ENDPOINT,
    rateLimit: env.RPC_RATE_LIMIT,
    maxBatchCallSize: 1,
    requestTimeout: 25_000,
  })
  .setFields({
    block: {
      logsBloom: true,
    },
    log: {
      topics: true,
      data: true,
      transactionHash: true,
      logIndex: true,
    },
    transaction: {
      input: true,
      sighash: true,
    },
  })
  .setFinalityConfirmation(env.RPC_FINALITY);

// every log the processor asks for; `assertLogsComplete` only covers this list
export const LOG_REQUESTS: LogRequest[] = [
  // objekt transfers
  {
    address: [Addresses.OBJEKT],
    topic0: [ABI_OBJEKT.events.Transfer.topic],
  },
  // single and batch como transfers
  {
    address: [Addresses.COMO],
    topic0: [
      ABI_COMO.events.TransferSingle.topic,
      ABI_COMO.events.TransferBatch.topic,
    ],
  },
  // gravity votes and reveals
  {
    address: [Addresses.GRAVITY],
    topic0: [ABI_GRAVITY.events.Voted.topic, ABI_GRAVITY.events.Revealed.topic],
  },
  // operator grants
  {
    address: [Addresses.OBJEKT],
    topic0: [ABI_OBJEKT.events.RoleGranted.topic],
    topic1: [OPERATOR_ROLE],
  },
  // implementation upgrades
  {
    address: [...UPGRADEABLE],
    topic0: [ABI_OBJEKT.events.Upgraded.topic],
  },
  // user operations of operator accounts
  {
    address: [...ENTRY_POINTS],
    ...UserOperationEvent.topicSelection({ sender: [...OPERATORS] }),
  },
];

for (const request of LOG_REQUESTS) {
  processor.addLog({ ...request, range: { from: COSMO_START_BLOCK } });
}

processor
  // transferability updates sent straight to the objekt contract
  .addTransaction({
    to: [Addresses.OBJEKT],
    sighash: [ABI_OBJEKT.functions.batchUpdateObjektTransferability.sighash],
    range: { from: COSMO_START_BLOCK },
  })
  // calls sent straight to an operator account, skipping the EntryPoint
  .addTransaction({
    to: [...OPERATORS],
    sighash: [execute.sighash, executeBatch.sighash],
    range: { from: COSMO_START_BLOCK },
  });

export { processor };
export type Fields = EvmBatchProcessorFields<typeof processor>;
export type Block = BlockHeader<Fields>;
export type Log = _Log<Fields>;
export type ProcessorContext<Store> = DataHandlerContext<Store, Fields>;
