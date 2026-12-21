import { Context, Effect, Layer, Option, Ref } from "effect";

export class MarketSync extends Context.Service<MarketSync>()(
  "app/MarketSync",
  {
    make: Effect.gen(function* () {
      return {
        /**
         * What `sync-market-stats` last synced in this process: none until a run has finished.
         * It lives in the service because a service is built once per process, while a task's
         * effect runs again on every tick.
         */
        synced: yield* Ref.make(
          Option.none<{
            // rows ever written to the source tables, as counted before that run's aggregate
            readonly writes: number;
            // when that run started, in epoch ms
            readonly at: number;
          }>(),
        ),
      };
    }),
  },
) {
  static readonly layer = Layer.effect(this, this.make);
}
