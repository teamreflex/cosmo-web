import {
  Config,
  Context,
  Data,
  Duration,
  Effect,
  Layer,
  Schedule,
  Schema,
} from "effect";
import {
  FetchHttpClient,
  HttpBody,
  HttpClient,
  HttpClientResponse,
} from "effect/http";

/**
 * How long one call may take, retries included. eRPC moves to its next
 * upstream after 15 seconds and answers within 30 whatever happens.
 */
const REQUEST_TIMEOUT = Duration.seconds(25);

// a JSON-RPC response carries exactly one of result or error
const BlockResponse = Schema.Union([
  Schema.Struct({
    // null while no upstream has the block
    result: Schema.NullOr(Schema.Struct({ timestamp: Schema.String })),
  }),
  Schema.Struct({
    error: Schema.Struct({ code: Schema.Number, message: Schema.String }),
  }),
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
     * The timestamp of a block, through eth_getBlockByNumber.
     */
    const blockTimestamp = Effect.fn("Chain.blockTimestamp")(function* (
      height: number,
    ) {
      const response = yield* client
        .post(endpoint, {
          body: HttpBody.jsonUnsafe({
            id: 1,
            jsonrpc: "2.0",
            method: "eth_getBlockByNumber",
            params: [`0x${height.toString(16)}`, false],
          }),
        })
        .pipe(
          Effect.andThen(HttpClientResponse.schemaBodyJson(BlockResponse)),
          Effect.timeoutOrElse({
            duration: REQUEST_TIMEOUT,
            orElse: () =>
              Effect.fail(new ChainRpcError({ description: "timed out" })),
          }),
          Effect.catchTags({
            SchemaError: (cause) =>
              Effect.fail(
                new ChainRpcError({ description: "bad response", cause }),
              ),
            HttpClientError: (cause) =>
              Effect.fail(
                new ChainRpcError({
                  description:
                    cause.response === undefined
                      ? cause.reason._tag
                      : `HTTP ${cause.response.status}`,
                  cause,
                }),
              ),
          }),
        );

      if ("error" in response) {
        return yield* new ChainRpcError({
          description: `RPC error ${response.error.code}: ${response.error.message}`,
        });
      }
      if (response.result === null) {
        return yield* new ChainRpcError({
          description: `block ${height} not found`,
        });
      }

      // block timestamps are hex-encoded unix seconds
      return new Date(parseInt(response.result.timestamp, 16) * 1000);
    });

    return { blockTimestamp };
  }),
}) {
  static readonly layer = Layer.effect(this, this.make).pipe(
    Layer.provide(FetchHttpClient.layer),
  );
}

/**
 * The RPC timed out, stayed rate limited or unreachable through its
 * retries, or answered with an error or a body that isn't the result.
 */
export class ChainRpcError extends Data.TaggedError("ChainRpcError")<{
  readonly description: string;
  readonly cause?: unknown;
}> {}
