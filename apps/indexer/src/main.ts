import { runCosmo } from "@apollo/cosmo/runtime";
import { fetchMetadataV3 } from "@apollo/cosmo/server/metadata";
import {
  type CosmoObjektMetadataV1,
  type NormalizedObjektMetadata,
  normalizeV3,
} from "@apollo/cosmo/types/metadata";
import { addr, Addresses, chunk, slugifyObjekt } from "@apollo/util";
import { type Store, TypeormDatabase } from "@subsquid/typeorm-store";
import { randomUUID } from "crypto";
import { In } from "typeorm";
import { env } from "./env";
import { fatal } from "./errors";
import { mirrorImages } from "./images";
import { assertLogsComplete } from "./log-check";
import {
  Collection,
  ComoBalance,
  ListEventOutbox,
  Objekt,
  type Transfer,
  Vote,
} from "./model";
import {
  assertContractsReviewed,
  readReveals,
  readTransferabilityUpdates,
} from "./operators";
import {
  type ComoBalanceEvent,
  parseBlocks,
  type RevealFunction,
  type TransferabilityUpdate,
  type VoteEvent,
} from "./parser";
import {
  CHAIN,
  LOG_REQUESTS,
  processor,
  type ProcessorContext,
} from "./processor";
import { numberNewObjekts, startSerialBatch } from "./serials";
import { readTransferability } from "./transferability";

// Base's height is kept apart from `squid_processor`, which still holds Abstract's
const db = new TypeormDatabase({
  supportHotBlocks: true,
  stateSchema: "squid_processor_base",
});

processor.run(db, async (ctx) => {
  await assertLogsComplete(ctx, LOG_REQUESTS);

  const {
    transfers,
    operatorCalls,
    comoBalanceUpdates,
    votes,
    revealed,
    roleGrants,
    upgrades,
  } = parseBlocks(ctx.blocks);

  await assertContractsReviewed(ctx, roleGrants, upgrades);

  if (env.ENABLE_OBJEKTS) {
    startSerialBatch(ctx);

    if (transfers.length > 0) {
      ctx.log.info(`Processing ${transfers.length} objekt transfers`);
    }

    // chunk everything into batches
    await chunk(transfers, env.COSMO_PARALLEL_COUNT, async (all) => {
      const chunk = await moveRemintedObjekts(ctx, all);
      const transferBatch: Transfer[] = [];
      const collectionBatch = new Map<string, Collection>();
      const objektBatch = new Map<string, Objekt>();
      const createdObjekts: { objekt: Objekt; collection: Collection }[] = [];

      // kick off metadata fetching
      const metadataResults = Promise.allSettled(
        chunk.map((transfer) =>
          runCosmo(fetchMetadataV3(transfer.tokenId)).then((m) =>
            normalizeV3(m, transfer.tokenId),
          ),
        ),
      );

      // read the minted tokens' transferability from the objekt contract
      const transferableResults = await readTransferability(
        ctx,
        chunk
          .filter((transfer) => transfer.from === Addresses.NULL)
          .map((transfer) => transfer.tokenId),
      );

      const results = await metadataResults;

      const metadataBatch = [];
      const failedTokenIds: string[] = [];
      let failure: Error | undefined;

      // pull valid metadata and failed tokens out
      for (const [index, transfer] of chunk.entries()) {
        const result = results[index];
        if (result?.status === "fulfilled") {
          metadataBatch.push({ transfer, metadata: result.value });
        } else {
          failedTokenIds.push(transfer.tokenId);
          failure ??= result?.reason;
        }
      }

      // fail hard on any metadata fetch failure so nothing is lost
      if (failedTokenIds.length > 0) {
        ctx.log.error(
          `Unable to fetch metadata for ${failedTokenIds.length}/${chunk.length} tokens: ${failedTokenIds.join(", ")}`,
        );

        throw await fatal(
          new Error("metadata fetch failed", { cause: failure }),
          {
            fingerprint: "indexer-metadata-fetch-failed",
            tag: "metadata",
            extra: { failedTokenIds, chunkSize: chunk.length },
          },
        );
      }

      // iterate over each objekt metadata request
      for (const { transfer, metadata } of metadataBatch) {
        // handle collection
        const collection = await handleCollection(
          ctx,
          metadata,
          collectionBatch,
          transfer,
        );
        collectionBatch.set(collection.slug, collection);

        // handle objekt
        const { objekt, created } = await handleObjekt(
          ctx,
          metadata,
          transferableResults,
          objektBatch,
          transfer,
        );
        objekt.collection = collection;
        objektBatch.set(objekt.id, objekt);
        if (created) {
          createdObjekts.push({ objekt, collection });
        }

        // handle transfer
        transfer.objekt = objekt;
        transfer.collection = collection;
        transferBatch.push(transfer);
      }

      // set serials for objekts minted after the v1 metadata cutoff
      await numberNewObjekts(ctx, createdObjekts, objektBatch);

      // mirror new or replaced images so the upsert carries their versions
      await mirrorImages(ctx, collectionBatch.values());

      // upsert collections
      if (collectionBatch.size > 0) {
        await ctx.store.upsert(Array.from(collectionBatch.values()));
      }

      // upsert objekts
      if (objektBatch.size > 0) {
        await ctx.store.upsert(Array.from(objektBatch.values()));
      }

      // upsert transfers
      if (transferBatch.length > 0) {
        await ctx.store.upsert(transferBatch);
      }

      // mints should not be inserted into the outbox
      const userTransfers = transferBatch.filter(
        (t) => t.from !== Addresses.NULL,
      );

      // insert outbox rows
      if (userTransfers.length > 0) {
        const outboxRows = userTransfers.map(
          (t) =>
            new ListEventOutbox({
              type: "transfer",
              transferId: t.id,
              fromAddress: t.from,
              toAddress: t.to,
              // store the slug (not the UUID) so the web-side drain can match
              // it directly against objekt_list_entries.collection_id, which is also a slug.
              collectionId: t.collection.slug,
              tokenId: t.tokenId,
              timestamp: new Date(t.timestamp),
              hash: t.hash,
            }),
        );
        await ctx.store.insert(outboxRows);
      }
    });

    // process transferability updates separately from transfers
    const transferability = await readTransferabilityUpdates(
      ctx,
      operatorCalls,
    );
    if (transferability.length > 0) {
      ctx.log.info(
        `Handling ${transferability.length} transferability updates`,
      );
      await handleTransferabilityUpdates(ctx, transferability);
    }

    // #region como balance updates
    if (comoBalanceUpdates.length > 0) {
      ctx.log.info(
        `Processing ${comoBalanceUpdates.length} COMO balance updates`,
      );
    }

    await chunk(comoBalanceUpdates, 2000, async (chunk) => {
      const comoBalanceBatch = new Map<string, ComoBalance>();
      for (const event of chunk) {
        const balances = await handleComoBalanceUpdate(
          ctx,
          comoBalanceBatch,
          event,
        );

        for (const balance of balances) {
          comoBalanceBatch.set(
            balanceKey({ owner: balance.owner, tokenId: balance.tokenId }),
            balance,
          );
        }
      }

      if (comoBalanceBatch.size > 0) {
        await ctx.store.upsert(Array.from(comoBalanceBatch.values()));
      }
    });
    // #endregion
  }

  if (env.ENABLE_GRAVITY) {
    // #region votes
    const voteBatch: Vote[] = [];

    if (votes.length > 0) {
      ctx.log.info(`Processing ${votes.length} gravity votes`);
    }

    for (const event of votes) {
      const vote = handleVoteCreation(event);
      voteBatch.push(vote);
    }

    if (voteBatch.length > 0) {
      await ctx.store.upsert(voteBatch);
    }
    // #endregion

    // #region reveals
    const reveals = await readReveals(ctx, revealed);
    if (reveals.length > 0) {
      ctx.log.info(`Processing ${reveals.length} gravity reveals`);
      await handleReveals(ctx, reveals);
    }
    // #endregion
  }
});

/**
 * Create or update the collection row.
 */
async function handleCollection(
  ctx: ProcessorContext<Store>,
  metadata: NormalizedObjektMetadata,
  buffer: Map<string, Collection>,
  transfer: Transfer,
) {
  const slug = slugifyObjekt(metadata.objekt.collectionId);

  // fetch from db
  let collection = await ctx.store.get(Collection, {
    where: {
      slug: slug,
    },
  });

  // fetch out of buffer
  if (!collection) {
    collection = buffer.get(slug);
  }

  // create
  if (!collection) {
    collection = new Collection({
      id: randomUUID(),
      contract: addr(metadata.objekt.tokenAddress),
      createdAt: new Date(transfer.timestamp),
      collectionId: metadata.objekt.collectionId,
      slug: slug,
      textColor: metadata.objekt.textColor,
      backImage: metadata.objekt.backImage,
      backgroundColor: metadata.objekt.backgroundColor,
      accentColor: metadata.objekt.accentColor,
      frontImageVersion: null,
      backImageVersion: null,
    });
  }

  const [artist] = metadata.objekt.artists;
  if (artist === undefined) {
    throw new Error(
      `collection ${metadata.objekt.collectionId} has no artists`,
    );
  }

  // set and/or update metadata
  collection.season = metadata.objekt.season;
  collection.member = metadata.objekt.member;
  collection.members = metadata.objekt.members;
  collection.artist = artist.toLowerCase();
  collection.collectionNo = metadata.objekt.collectionNo;
  collection.class = metadata.objekt.class;
  collection.comoAmount = metadata.objekt.comoAmount;
  collection.onOffline = metadata.objekt.collectionNo.includes("Z")
    ? "online"
    : "offline";
  collection.thumbnailImage = metadata.objekt.thumbnailImage;
  collection.frontImage = metadata.objekt.frontImage;
  // v3 metadata has no back image, so only overwrite when COSMO sends one.
  if (metadata.objekt.backImage !== "") {
    collection.backImage = metadata.objekt.backImage;
  }

  return collection;
}

/**
 * Create or update the objekt row.
 */
async function handleObjekt(
  ctx: ProcessorContext<Store>,
  metadata: CosmoObjektMetadataV1,
  minted: ReadonlyMap<string, boolean>,
  buffer: Map<string, Objekt>,
  transfer: Transfer,
) {
  // fetch out of buffer
  let objekt = buffer.get(transfer.tokenId);

  // fetch from db
  if (!objekt) {
    objekt = await ctx.store.get(Objekt, transfer.tokenId);
  }

  // if not new, update fields. skip transferable and serial
  if (objekt) {
    objekt.receivedAt = new Date(transfer.timestamp);
    objekt.owner = addr(transfer.to);
    return { objekt, created: false };
  }

  // an unknown token's first transfer is its mint, which is what was read
  const transferable = minted.get(transfer.tokenId);
  if (transferable === undefined) {
    throw new Error(`objekt ${transfer.tokenId} is unknown but was not minted`);
  }

  // otherwise create it; numberNewObjekts replaces v3's serial 0 after the cutoff
  return {
    objekt: new Objekt({
      id: transfer.tokenId,
      mintedAt: new Date(transfer.timestamp),
      receivedAt: new Date(transfer.timestamp),
      owner: addr(transfer.to),
      serial: metadata.objekt.objektNo,
      transferable,
    }),
    created: true,
  };
}

/**
 * MODHAUS keeps re-minting Abstract objekts to accounts its bulk re-mint below COSMO_START_BLOCK
 * skipped. Such an objekt keeps its Abstract history and its `received_at`, so its re-mint only
 * moves it to the account's Base address: no transfer or outbox row, and no metadata fetch.
 * Returns the transfers left to handle.
 */
async function moveRemintedObjekts(
  ctx: ProcessorContext<Store>,
  transfers: Transfer[],
) {
  const mints = transfers.filter((t) => t.from === Addresses.NULL);
  if (mints.length === 0) {
    return transfers;
  }

  // the collection is loaded so the upsert writes it back instead of clearing it
  const reminted = await ctx.store.find(Objekt, {
    where: { id: In(mints.map((t) => t.tokenId)) },
    relations: { collection: true },
  });
  if (reminted.length === 0) {
    return transfers;
  }

  const objektsById = new Map(reminted.map((o) => [o.id, o] as const));
  for (const mint of mints) {
    const objekt = objektsById.get(mint.tokenId);
    if (objekt) {
      objekt.owner = addr(mint.to);
    }
  }
  ctx.log.info(`Moving ${reminted.length} re-minted objekts to Base owners`);
  await ctx.store.upsert(reminted);

  return transfers.filter(
    (t) => t.from !== Addresses.NULL || !objektsById.has(t.tokenId),
  );
}

/**
 * Update a batch of transferability updates, recording each applied update in
 * the outbox so the web drain sees the serial change.
 */
async function handleTransferabilityUpdates(
  ctx: ProcessorContext<Store>,
  updates: TransferabilityUpdate[],
) {
  const objekts = await ctx.store.find(Objekt, {
    where: { id: In(updates.map((u) => u.tokenId)) },
    relations: { collection: true },
  });
  const objektsById = new Map(objekts.map((o) => [o.id, o] as const));
  const outboxRows: ListEventOutbox[] = [];

  for (const update of updates) {
    const objekt = objektsById.get(update.tokenId);
    if (objekt) {
      objekt.transferable = update.transferable;
      outboxRows.push(
        new ListEventOutbox({
          type: "transferability",
          transferable: update.transferable,
          collectionId: objekt.collection.slug,
          tokenId: update.tokenId,
          timestamp: new Date(update.timestamp),
          hash: update.hash,
        }),
      );
    } else {
      ctx.log.error(
        `Unable to find objekt ${update.tokenId} for transferability update`,
      );
    }
  }

  if (objekts.length > 0) {
    await ctx.store.upsert(objekts);
  }

  if (outboxRows.length > 0) {
    await ctx.store.insert(outboxRows);
  }
}

const EXCLUDE = Object.values(Addresses);

/**
 * Update como balance.
 */
async function handleComoBalanceUpdate(
  ctx: ProcessorContext<Store>,
  buffer: Map<string, ComoBalance>,
  event: ComoBalanceEvent,
) {
  const toUpdate: ComoBalance[] = [];

  if (EXCLUDE.includes(event.from) === false) {
    const from = await getBalance(ctx, buffer, event.from, event.tokenId);

    from.amount -= event.value;
    toUpdate.push(from);
  }

  if (EXCLUDE.includes(event.to) === false) {
    const to = await getBalance(ctx, buffer, event.to, event.tokenId);

    to.amount += event.value;
    toUpdate.push(to);
  }

  return toUpdate;
}

/**
 * For the sake of not being able to mess this up.
 */
function balanceKey({ owner, tokenId }: { owner: string; tokenId: number }) {
  return `${owner}-${tokenId}`;
}

/**
 * Fetch a como balance from the buffer, db or create a new one.
 */
async function getBalance(
  ctx: ProcessorContext<Store>,
  buffer: Map<string, ComoBalance>,
  owner: string,
  tokenId: number,
) {
  let balance = buffer.get(balanceKey({ owner, tokenId }));

  // fetch from db
  if (!balance) {
    balance = await ctx.store.get(ComoBalance, {
      where: { owner, tokenId },
    });
  }

  // create
  if (!balance) {
    balance = new ComoBalance({
      id: randomUUID(),
      tokenId: tokenId,
      owner: owner,
      amount: BigInt(0),
    });
  }

  return balance;
}

/**
 * Create a new vote row.
 */
function handleVoteCreation(event: VoteEvent) {
  return new Vote({
    id: randomUUID(),
    chain: CHAIN,
    from: event.from,
    createdAt: new Date(event.timestamp),
    tokenId: event.tokenId,
    pollId: event.pollId,
    amount: event.tokenAmount,
    blockNumber: event.blockNumber,
    logIndex: event.logIndex,
    hash: event.hash,
    candidateId: null,
  });
}

/**
 * Match reveals to votes and update candidateId.
 */
async function handleReveals(
  ctx: ProcessorContext<Store>,
  reveals: RevealFunction[],
) {
  // Group reveals by (tokenId, pollId)
  const grouped = new Map<string, RevealFunction[]>();
  for (const reveal of reveals) {
    const key = `${reveal.tokenId}-${reveal.pollId}`;
    const existing = grouped.get(key) ?? [];
    existing.push(reveal);
    grouped.set(key, existing);
  }

  for (const [key, pollReveals] of grouped) {
    const [tokenId, pollId] = key.split("-").map(Number);

    // every vote of this chain's poll, ordered by position (blockNumber, logIndex)
    const votes = await ctx.store.find(Vote, {
      where: { chain: CHAIN, tokenId, pollId },
      order: { blockNumber: "ASC", logIndex: "ASC" },
    });

    // Match each reveal to its vote by position
    const toUpdate: Vote[] = [];
    for (const reveal of pollReveals) {
      const vote = votes[reveal.position];
      if (vote && vote.candidateId === null) {
        vote.candidateId = reveal.candidateId;
        toUpdate.push(vote);
      }
    }

    if (toUpdate.length > 0) {
      await ctx.store.upsert(toUpdate);
    }
  }
}
