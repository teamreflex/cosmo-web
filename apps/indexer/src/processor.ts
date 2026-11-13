import { Addresses, type Chain } from "@apollo/util";
import {
  type BlockHeader,
  type DataHandlerContext,
  EvmBatchProcessor,
  type EvmBatchProcessorFields,
  type Log as _Log,
  type Transaction as _Transaction,
} from "@subsquid/evm-processor";
import * as ABI_COMO from "./abi/como";
import {
  ENTRY_POINTS,
  execute,
  executeBatchV7,
  executeBatchV8,
  UserOperationEvent,
} from "./abi/erc4337";
import * as ABI_GRAVITY from "./abi/gravity";
import * as ABI_OBJEKT from "./abi/objekt";
import { env } from "./env";
import type { LogRequest } from "./log-check";

/**
 * TODO: the first Base block after MODHAUS' re-mint has finished, so the
 * re-mint's own mints never reach `objekt`. Found by scanning the objekt
 * contract's mint `Transfer` logs once the re-mint is done.
 */
const COSMO_START_BLOCK = 0;

// the chain the contracts below are on, stored on every vote
export const CHAIN: Chain = "base";

// keccak256("OPERATOR_ROLE"): who may call batchUpdateObjektTransferability on the objekt contract
export const OPERATOR_ROLE =
  "0x97667070c54ef182b0f5858b034beac1b6f3089aa2d3188bb1e8929f4fa9b929";

/**
 * Every account holding OPERATOR_ROLE on the objekt contract, lowercased.
 * Their calls are the only source of transferability updates, so an account
 * missing here has its updates dropped silently: a grant to one stops the
 * indexer until the account is added.
 *
 * TODO: the accounts of every `RoleGranted(OPERATOR_ROLE)` log the objekt
 * contract emitted up to COSMO_START_BLOCK, read with `eth_getLogs` once
 * MODHAUS has deployed on Base mainnet.
 */
export const OPERATORS: readonly string[] = [];

/**
 * Implementations the objekt and gravity proxies were upgraded to after
 * COSMO_START_BLOCK, lowercased, added once `src/abi` and the parser were
 * checked against them. An upgrade to any other stops the indexer.
 */
export const REVIEWED_IMPLEMENTATIONS: readonly string[] = [];

/**
 * TODO: delete once the Base addresses in @apollo/util, COSMO_START_BLOCK and
 * OPERATORS are set. A run before then would record a height in the state
 * schema that a later, correct run resumes from, skipping everything below.
 */
if (Addresses.OBJEKT === Addresses.NULL) {
  throw new Error("COSMO's Base mainnet contracts are not configured yet");
}

// oxlint-disable-next-line no-console -- startup banner logs before the squid logger exists
console.log(
  `[processor] Starting processor with objekts ${env.ENABLE_OBJEKTS} and gravity ${env.ENABLE_GRAVITY}`,
);

/**
 * The client retries HTTP errors and exits on a JSON-RPC error, so both
 * settings keep eRPC's failures on the HTTP side. eRPC answers a batch with
 * 200 whatever its items hit, but a lone request with 429 when every
 * upstream is rate limited. And eRPC's own 30s timeout is a JSON-RPC error,
 * so the client gives up first.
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

/**
 * Every log the processor asks for. `assertLogsComplete` reads the same list
 * to tell which logs a block that came back empty has to be proven free of.
 */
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
    address: [Addresses.OBJEKT, Addresses.GRAVITY],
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
    sighash: [execute.sighash, executeBatchV7.sighash, executeBatchV8.sighash],
    range: { from: COSMO_START_BLOCK },
  });

export { processor };
export type Fields = EvmBatchProcessorFields<typeof processor>;
export type Block = BlockHeader<Fields>;
export type Log = _Log<Fields>;
export type Transaction = _Transaction<Fields>;
export type ProcessorContext<Store> = DataHandlerContext<Store, Fields>;
