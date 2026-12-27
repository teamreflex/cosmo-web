import { addr } from "@apollo/util";
import type { BlockData } from "@subsquid/evm-processor";
import type { Store } from "@subsquid/typeorm-store";
import { fatal } from "./errors";
import type { Fields, Log, ProcessorContext } from "./processor";

export type LogRecord = Pick<Log, "address" | "topics" | "data" | "transactionHash" | "logIndex">;

/**
 * Whether one of the contracts logged this event, going by topic0 alone.
 * `event.is()` also compares the number of topics, so it turns down the logs of a contract that
 * changed which fields are indexed. Those have to reach `decodeLog`, which throws on them.
 */
export function isEvent(
  log: Pick<LogRecord, "address" | "topics">,
  contracts: readonly string[],
  event: { topic: string },
) {
  return contracts.includes(addr(log.address)) && log.topics[0] === event.topic;
}

export class LogDecodingError extends Error {
  constructor(
    readonly log: LogRecord,
    options: ErrorOptions,
  ) {
    super(
      `log ${log.logIndex} of transaction ${log.transactionHash} from ${log.address} can't be decoded`,
      options,
    );
  }
}

export function decodeLog<Args>(log: LogRecord, event: { decode(log: LogRecord): Args }) {
  try {
    return event.decode(log);
  } catch (cause) {
    throw new LogDecodingError(log, { cause });
  }
}

/**
 * Parse the batch's blocks, stopping on a log that can't be decoded, because a batch committed
 * without it is never read again. Fetching the batch again fixes a damaged RPC answer. A log that
 * keeps failing means `src/abi` doesn't match the contract.
 */
export async function parseOrStop<Parsed>(
  ctx: ProcessorContext<Store>,
  parse: (blocks: BlockData<Fields>[]) => Parsed,
) {
  try {
    return parse(ctx.blocks);
  } catch (error) {
    if (!(error instanceof LogDecodingError)) {
      throw error;
    }
    ctx.log.error(error.message);
    throw await fatal(new Error("log decoding failed", { cause: error }), {
      fingerprint: "indexer-log-decoding-failed",
      tag: "log-decoding",
      extra: {
        contract: error.log.address,
        transaction: error.log.transactionHash,
        logIndex: error.log.logIndex,
      },
    });
  }
}
