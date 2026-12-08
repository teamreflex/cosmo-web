/**
 * eRPC in front of Base mainnet for the indexer. A paid provider carries the
 * load while its key is set, and free public endpoints take over whatever it
 * fails. The rules behind each choice are in README.md.
 */

const CHAIN_ID = 8453;

/**
 * Free public endpoints that held up under the indexer's load. Each range
 * threshold is the widest eth_getLogs span the endpoint answers in one call.
 */
const publicUpstreams = [
  {
    id: "publicnode",
    endpoint: "https://base-rpc.publicnode.com",
    evm: { getLogsAutoSplittingRangeThreshold: 10000 },
  },
  {
    id: "tenderly",
    endpoint: "https://base.gateway.tenderly.co",
    evm: { getLogsAutoSplittingRangeThreshold: 1000 },
  },
  {
    id: "blockpi",
    endpoint: "https://base.public.blockpi.network/v1/rpc/public",
    evm: { getLogsAutoSplittingRangeThreshold: 5000 },
  },
  {
    id: "daybreak",
    endpoint: "https://base.daybreak-rpc.network",
    evm: {
      getLogsAutoSplittingRangeThreshold: 2000,
      // keeps ~130k blocks of receipts and answers eth_getLogs below them with an empty list
      blockAvailability: { lower: { latestBlockMinus: 100000 } },
    },
    // prunes state after ~10k blocks, which a pinned eth_call during catch-up reaches past
    ignoreMethods: ["eth_call"],
  },
  {
    id: "pocket",
    endpoint: "https://base.api.pocket.network",
    evm: { getLogsAutoSplittingRangeThreshold: 10000 },
  },
  {
    id: "sentio",
    endpoint: "https://base.rpc.sentio.xyz",
    // a wider eth_getLogs is refused with a 429, which would count as throttling
    evm: { getLogsAutoSplittingRangeThreshold: 1000 },
  },
  {
    id: "base",
    endpoint: "https://mainnet.base.org",
    tags: ["tier:fallback"],
    // refuses eth_syncing, which the state poller would otherwise keep asking
    evm: { skipSyncingCheck: true },
    // answers 429 to eth_getLogs at any range
    ignoreMethods: ["eth_getLogs"],
  },
];

/**
 * Keyed providers, each present only while its variable is set. A paid plan
 * goes in `tier:paid`, ahead of the free pool; a free plan goes in
 * `tier:fallback`, so its quota is spent only on what everything else failed.
 * A free plan whose eth_getLogs span is narrow ignores the method instead of
 * setting a range threshold, because eRPC splits every request by the
 * smallest threshold in the pool.
 */
const keyedUpstreams = [
  {
    id: "chainstack",
    key: process.env.CHAINSTACK_API_KEY,
    endpoint: (key: string) =>
      `https://base-mainnet.core.chainstack.com/${key}`,
    tags: ["tier:paid"],
    evm: { getLogsAutoSplittingRangeThreshold: 10000 },
  },
  {
    id: "alchemy",
    key: process.env.ALCHEMY_API_KEY,
    endpoint: (key: string) => `https://base-mainnet.g.alchemy.com/v2/${key}`,
    tags: ["tier:fallback"],
    // the free plan answers eth_getLogs over 10 blocks at most
    ignoreMethods: ["eth_getLogs"],
  },
  {
    id: "coinbase",
    key: process.env.COINBASE_API_KEY,
    endpoint: (key: string) =>
      `https://api.developer.coinbase.com/rpc/v1/base/${key}`,
    tags: ["tier:fallback"],
  },
  {
    id: "drpc",
    key: process.env.DRPC_API_KEY,
    endpoint: (key: string) =>
      `https://lb.drpc.org/ogrpc?network=base&dkey=${key}`,
    tags: ["tier:fallback"],
    // the free plan answers eth_getLogs over 100 blocks at most
    ignoreMethods: ["eth_getLogs"],
  },
].flatMap(({ key, endpoint, ...upstream }) =>
  key ? [{ ...upstream, endpoint: endpoint(key) }] : [],
);

export default {
  logLevel: "warn",
  server: {
    // nothing sits in front to drain towards
    waitBeforeShutdown: "1s",
    waitAfterShutdown: "1s",
  },
  projects: [
    {
      id: "main",
      networks: [
        {
          architecture: "evm",
          evm: {
            chainId: CHAIN_ID,
            getLogsMaxAllowedRange: 10000,
            // a range too wide for an upstream is split into this many calls at once
            getLogsSplitConcurrency: 2,
          },
          // one attempt sweeps the whole ranked list, so this is four sweeps within 30s
          failsafe: [
            {
              matchMethod: "*",
              timeout: { duration: "30s" },
              retry: {
                maxAttempts: 4,
                delay: "200ms",
                backoffMaxDelay: "2s",
                backoffFactor: 1.5,
                jitter: "100ms",
              },
              hedge: null,
            },
          ],
          /**
           * One ranking for every method. A ranking per method scores an
           * upstream the method hasn't used yet as perfect, which keeps
           * unseating the primary. The paid tier comes first, then the free
           * primaries by score, then the fallback tier, so a request reaches
           * each tier only after every upstream before it failed.
           */
          selectionPolicy: {
            evalInterval: "15s",
            evalScope: "network",
            evalFunc: `(upstreams, ctx) => {
              const healthy = upstreams
                .removeCordoned()
                .excludeIf(all(samplesAbove(10), errorRateAbove(0.5)))
                .excludeIf(all(samplesAbove(10), throttleRateAbove(0.2)))
                .excludeIf(latencyAbove(10_000))
                .excludeIf(any(blockNumberLagAbove(25), blockSecondsLagAbove(10)), { probe: false })
                .whenEmpty(() => upstreams);

              return healthy
                .byTag('tier:paid')
                .sortByScore(PREFER_FASTEST)
                .union(
                  healthy
                    .byTag(['!tier:paid', '!tier:fallback'])
                    .sortByScore(PREFER_FASTEST)
                    .stickyPrimary({ hysteresis: 0.5, minSwitchInterval: '120s' }),
                )
                .union(healthy.byTag('tier:fallback').sortByScore(PREFER_FASTEST))
                .probeExcluded({ sampleRate: 0.02, minSamples: 10, minSamplesWindow: '120s', maxConcurrent: 1, timeout: '10s' });
            }`,
          },
        },
      ],
      // no retry on the same upstream: the next one in the list is asked instead
      upstreamDefaults: {
        failsafe: [
          {
            matchMethod: "*",
            timeout: { duration: "15s" },
            retry: null,
            hedge: null,
          },
        ],
      },
      // the chain id is stated on each upstream so none is asked for it at startup
      upstreams: [...publicUpstreams, ...keyedUpstreams].map((upstream) => ({
        ...upstream,
        evm: { chainId: CHAIN_ID, ...upstream.evm },
      })),
    },
  ],
};
