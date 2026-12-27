import { Config, Context, Data, Duration, Effect, Layer, Schedule, Schema } from "effect";
import { FetchHttpClient, HttpBody, HttpClient, HttpClientResponse } from "effect/http";
import { mintComo, Receipt } from "./receipts";

/**
 * How long one call may take, retries included. eRPC moves to its next
 * upstream after 15 seconds and answers within 30 whatever happens.
 */
const REQUEST_TIMEOUT = Duration.seconds(25);

const Block = Schema.Struct({ timestamp: Schema.String });

// a JSON-RPC response carries exactly one of result or error
const rpcResponse = <A, I>(result: Schema.Codec<A, I>) =>
  Schema.Union([
    // null while no upstream has what was asked for
    Schema.Struct({ result: Schema.NullOr(result) }),
    Schema.Struct({ error: Schema.Struct({ code: Schema.Number, message: Schema.String }) }),
  ]);

/**
 * The chain COSMO runs on, read through the eRPC proxy at `RPC_ENDPOINT`.
 * Every call is one JSON-RPC request, never a batch, because eRPC answers a
 * batch with HTTP 200 whatever its items hit and only a lone request shows
 * a rate limit as HTTP 429.
 */
export class Chain extends Context.Service<Chain>()("app/Chain", {
  make: Effect.gen(function* () {
    const endpoint = yield* Config.String("RPC_ENDPOINT");
    // a 429 means every upstream is rate limited right now, so it is retried
    // like a 5xx or a refused connection
    const client = (yield* HttpClient.HttpClient).pipe(
      HttpClient.retryTransient({
        schedule: Schedule.exponential(Duration.seconds(1)),
        times: 3,
      }),
      HttpClient.filterStatusOk,
    );

    /**
     * Send one JSON-RPC request about a block or transaction, and fail when nothing is found.
     */
    const call = Effect.fn("Chain.call")(function* <A, I>(
      method: string,
      params: readonly [subject: string, ...rest: boolean[]],
      result: Schema.Codec<A, I>,
    ) {
      const failure = (reason: string, cause?: unknown) =>
        new ChainRpcError({ message: `${method} ${params[0]}: ${reason}`, cause });

      const response = yield* client
        .post(endpoint, {
          body: HttpBody.jsonUnsafe({ id: 1, jsonrpc: "2.0", method, params }),
        })
        .pipe(
          Effect.andThen(HttpClientResponse.schemaBodyJson(rpcResponse(result))),
          Effect.timeoutOrElse({
            duration: REQUEST_TIMEOUT,
            orElse: () => Effect.fail(failure("timed out")),
          }),
          Effect.catchTags({
            SchemaError: (cause) => Effect.fail(failure("bad response", cause)),
            HttpClientError: (cause) =>
              Effect.fail(
                failure(
                  cause.response === undefined
                    ? cause.reason._tag
                    : `HTTP ${cause.response.status}`,
                  cause,
                ),
              ),
          }),
        );

      if ("error" in response) {
        return yield* failure(`RPC error ${response.error.code}: ${response.error.message}`);
      }
      if (response.result === null) {
        return yield* failure("not found");
      }
      return response.result;
    });

    /**
     * The timestamp of a block.
     */
    const blockTimestamp = Effect.fn("Chain.blockTimestamp")(function* (height: number) {
      const block = yield* call("eth_getBlockByNumber", [`0x${height.toString(16)}`, false], Block);
      // block timestamps are hex-encoded unix seconds
      return new Date(parseInt(block.timestamp, 16) * 1000);
    });

    /**
     * The COMO paid out with each objekt a transaction minted, by token id.
     */
    const comoByMint = Effect.fn("Chain.comoByMint")(function* (hash: string) {
      return mintComo(yield* call("eth_getTransactionReceipt", [hash], Receipt));
    });

    return { blockTimestamp, comoByMint };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make).pipe(Layer.provide(FetchHttpClient.layer));
}

/**
 * The RPC timed out, stayed rate limited or unreachable through its
 * retries, or answered with an error or a body that isn't the result.
 */
export class ChainRpcError extends Data.TaggedError("ChainRpcError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}
