# erpc

[eRPC](https://docs.erpc.cloud) in front of Base mainnet. The indexer reaches the chain only through it, at `/main/evm/8453`. `erpc.ts` is the whole configuration, and the Dockerfile bakes it into the pinned image.

## Why it exists

- Free public endpoints throttle by data volume, lag and disappear, so no single one can carry the indexer. eRPC moves a request to the next upstream when one fails, and the client never sees it.
- The pool in `erpc.ts` is the set that held up under the indexer's load. A keyed provider joins it while its environment variable is set.

## A request

```
  client request
        |
        v
  ordered upstream list, re-ranked every 15s
    primaries by score, the first one sticky  -->  fallback tier at the tail
        |
        v
  sweep: try each upstream in order until one answers
    skipped: an upstream whose ignoreMethods names the method
    next upstream on: 429, 5xx, a 15s timeout, a null result, pruned state
        |
        +-- answered ---------------------> response
        +-- all rate limited -------------> HTTP 429
        +-- all failed -> sweep again, up to 4 sweeps -> JSON-RPC error
        +-- 30s passed -------------------> JSON-RPC error
```

- The sticky primary serves every method until another upstream scores 50% better, with at most one switch every two minutes, so consecutive blocks come from one endpoint.
- An upstream leaves the list while more than 20% of its answers are 429s or more than 50% are errors, and returns when the 2% of traffic mirrored to it comes back clean.
- `eth_blockNumber` and `eth_chainId` are answered by eRPC itself. The head is the second-highest among the upstreams, so it trails the real one by a few seconds.

## What a client gets

| Situation                                  | Single request              | Item in a batch     |
| ------------------------------------------ | --------------------------- | ------------------- |
| one upstream fails, another answers        | the answer                  | the answer          |
| a block or transaction no upstream has yet | `null`                      | `null`              |
| every upstream is rate limited             | HTTP 429, JSON-RPC `-32005` | HTTP 200, `-32005`  |
| every upstream fails another way           | HTTP 200, a JSON-RPC error  | HTTP 200, the error |
| 30 seconds pass                            | HTTP 200, JSON-RPC `-32603` | HTTP 200, `-32603`  |

- A batch is always answered with HTTP 200, so only a client sending single requests can tell a rate limit from the status.
- How the indexer's client is set up around this table is in [`apps/indexer/CLAUDE.md`](../indexer/CLAUDE.md#rpc).

## Rules

- Never give eRPC a rate limit budget (`rateLimiters`, `rateLimitBudget`), because its rejection is a JSON-RPC error the indexer exits on. The indexer's `RPC_RATE_LIMIT` caps the load instead.
- No hedging: a second copy of each request doubles the load that gets free endpoints to throttle.
- No batching to upstreams (`jsonRpc.supportsBatch`), because some public endpoints answer batches with 503.
- No `database` section. It is what would turn on the cache, and the indexer only reads the tip.
- Keep `enforceGetLogsBlockRange` on. An upstream that hasn't reached a block answers `eth_getLogs` with an empty list, and this check is what stops eRPC from asking one.
- A custom `evalFunc` replaces eRPC's whole default policy, so it has to exclude, rank and probe by itself.
- Keep `evalScope: "network"`. With a ranking per method, an upstream a method hasn't used yet scores as perfect and takes the primary from endpoints that carry the head without a 429.
- eRPC ranks only the upstreams that were up at boot until its second ranking 15 seconds in. The image's healthcheck first passes after 20, so a client that waits for it meets the whole pool.
- An upstream that sets `evm` or `failsafe` gets nothing from `upstreamDefaults` for that block.
- `tags: ["tier:fallback"]` puts an upstream after every primary, so it only sees what all of them failed.
- Start eRPC with `--config`. Without a config it serves from every public endpoint it knows.

## Endpoints that failed vetting

| Endpoint                        | Why it is out                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------- |
| `rpc.baseazul.dev`              | a per-IP data budget every 10 minutes, so about half its answers were 429s      |
| `rpc.degenprotocol.io/base`     | 12,000 requests a day, then a paywall aimed at indexers                         |
| `8453.rpc.thirdweb.com`         | answers eRPC with a Cloudflare bot challenge                                    |
| `rpc.swiftnodes.io/rpc/base`    | no `eth_call`, 403 on `eth_getLogs`, 400 on batches                             |
| `base-mainnet.gateway.tatum.io` | 429 on nearly everything                                                        |
| `api.blockvectra.com` public    | can't answer the `finalized` block, so eRPC's state poller fails on it for good |

## Keyed providers

| Variable             | Provider     |
| -------------------- | ------------ |
| `ALCHEMY_API_KEY`    | Alchemy      |
| `CHAINSTACK_API_KEY` | Chainstack   |
| `COINBASE_API_KEY`   | Coinbase CDP |
| `DRPC_API_KEY`       | dRPC         |

- An unset or empty variable leaves the provider out of the pool. Compose passes each from `ERPC_<name>` in `.env`.
- A keyed provider joins the fallback tier, so its quota is only spent on requests every free endpoint failed.
- None of the four has been tried with a real key. Run the check below the first time one is set.
- To add one, append to `keyedUpstreams` in `erpc.ts` and pass its variable through `docker-compose.yml`.
- Before trusting a new endpoint, force each request type onto it with the `X-ERPC-Use-Upstream: <id>` header: a full `eth_getBlockByNumber`, `eth_getLogs` with an address filter, `eth_call` with `{ "blockHash": "0x…", "requireCanonical": true }`, and `eth_getTransactionByHash`.

## Changing the config

1. Edit `erpc.ts`. Nothing in the repo type-checks it: eRPC loading it is the check.
2. Print what eRPC makes of it, defaults included: `docker run --rm -v ./apps/erpc/erpc.ts:/erpc.ts:ro ghcr.io/erpc/erpc:0.5.0 /erpc-server dump --config /erpc.ts`. An unknown key fails the load.
3. Start it and send the requests above. The response headers `X-ERPC-Upstreams` and `X-ERPC-Upstream-Attempts` name every upstream a request went through.
4. Watch `erpc_selection_position`, `erpc_upstream_request_total` and `erpc_rate_limits_total` on port 4001, which Compose doesn't publish.

- The docs describe eRPC's main branch. Check a key against the pinned version with `dump` before using it.
- Bump the image tag in the Dockerfile and in the command above together.
