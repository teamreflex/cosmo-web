import { keccak256 } from "@subsquid/evm-abi";
import type { Store } from "@subsquid/typeorm-store";
import * as z from "zod";
import { fatal, settleAll } from "./errors";
import type { ProcessorContext } from "./processor";

// a log subscription: any of the addresses, with any of the listed topics at each position
export type LogRequest = {
  address: string[];
  topic0: string[];
  topic1?: string[];
  topic2?: string[];
};

const LogsResult = z.array(z.object({ blockHash: z.string() }));

// the three bits a bloom sets for an address or topic, as [byte, mask] pairs
const bloomBits = new Map<string, [number, number][]>();

/**
 * A header bloom is 2048 bits. Each logged address and topic sets three of them, picked by the
 * first three byte pairs of its hash and counted from the end of the bloom.
 */
function bitsOf(value: string) {
  let bits = bloomBits.get(value);
  if (bits === undefined) {
    const hash = keccak256(value);
    bits = [0, 2, 4].map((offset): [number, number] => {
      const bit = hash.readUInt16BE(offset) & 2047;
      return [255 - (bit >> 3), 1 << (bit & 7)];
    });
    bloomBits.set(value, bits);
  }
  return bits;
}

/**
 * The requests a block may hold a log for, going by its header's bloom.
 * A bloom never misses what was logged, so a request left out has no log in the block.
 */
export function possibleRequests(logsBloom: string, requests: LogRequest[]) {
  const bloom = Buffer.from(logsBloom.slice(2), "hex");
  const has = (value: string) =>
    bitsOf(value).every(([byte, mask]) => (bloom.readUInt8(byte) & mask) !== 0);

  return requests.filter((request) =>
    [request.address, request.topic0, request.topic1, request.topic2].every(
      (values) => values === undefined || values.some(has),
    ),
  );
}

/**
 * Prove no block of the batch lost its logs: an endpoint that answers the filtered log query
 * before it has a block returns nothing, which reads the same as a block with no matching logs.
 * A block that came empty is cleared by its header's bloom, or asked again by hash, which a node
 * without the block answers with an error instead of an empty list.
 */
export async function assertLogsComplete(
  ctx: ProcessorContext<Store>,
  requests: LogRequest[],
) {
  const unproven = ctx.blocks
    .filter((block) => block.logs.length === 0)
    .flatMap(({ header }) =>
      possibleRequests(header.logsBloom, requests).map((request) => ({
        header,
        request,
      })),
    );

  const { failed, failure } = await settleAll(
    unproven,
    async ({ header, request }) => {
      const topics = [
        request.topic0,
        request.topic1 ?? null,
        request.topic2 ?? null,
      ];
      while (topics.at(-1) === null) {
        topics.pop();
      }

      const logs = LogsResult.parse(
        await ctx._chain.client.call("eth_getLogs", [
          { blockHash: header.hash, address: request.address, topics },
        ]),
      );
      if (logs.length > 0) {
        throw new Error(
          `block ${header.height} has ${logs.length} logs the batch lacks`,
        );
      }
    },
  );
  const failedBlocks = failed.map(({ header }) => header.height);

  // fail hard so the batch is fetched again instead of committed without its logs
  if (failedBlocks.length > 0) {
    ctx.log.error(
      `Unable to prove ${failedBlocks.length}/${unproven.length} empty log answers: blocks ${failedBlocks.join(", ")}`,
    );
    throw await fatal(new Error("log check failed", { cause: failure }), {
      fingerprint: "indexer-log-check-failed",
      tag: "logs",
      extra: { failedBlocks, checked: unproven.length },
    });
  }
}
