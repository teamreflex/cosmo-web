import { Addresses } from "@apollo/util";
import { describe, expect, it } from "bun:test";
import {
  batchMints,
  type ChainItem,
  chainTransfers,
  groupTransfers,
  pairSpins,
  rowTransfers,
  tradedIds,
  unfinishedChains,
} from "../src/lib/universal/transfer-grouping";
import type { TransferObjekt, TransferRow } from "../src/lib/universal/transfers";

const OWNER = "0x000000000000000000000000000000000000aaaa";
const ALICE = "0x000000000000000000000000000000000000bbbb";
const BOB = "0x000000000000000000000000000000000000cccc";
const BASE = Date.parse("2026-10-06T12:00:00Z");

function transfer(id: string, minute: number, from: string, to: string): TransferObjekt {
  return {
    transfer: {
      id,
      hash: `0x${id}`,
      como: null,
      from,
      to,
      timestamp: new Date(BASE + minute * 60_000),
      tokenId: "1",
      objektId: id,
      collectionId: "collection",
    },
    serial: null,
    isReprint: false,
    collection: null,
  };
}

/**
 * Pick the page's row transfers, then fold them, as the server does. `related`
 * defaults to the page, all of it in the stream.
 */
function group(
  page: TransferObjekt[],
  {
    related = page,
    inStream = new Set(related.map((t) => t.transfer.id)),
    rewards = new Map<string, TransferObjekt>(),
    now = BASE + 60 * 60_000,
  }: {
    related?: TransferObjekt[];
    inStream?: Set<string>;
    rewards?: Map<string, TransferObjekt>;
    now?: number;
  } = {},
): TransferRow[] {
  const pairs = new Map([...rewards].map(([spinId, reward]) => [spinId, reward.transfer.id]));
  const rewardIds = new Set(pairs.values());
  return groupTransfers({
    address: OWNER,
    page: rowTransfers(
      page,
      new Map<string, ChainItem[]>([
        ...chainTransfers(OWNER, related),
        ...batchMints(related.filter((t) => !rewardIds.has(t.transfer.id))),
      ]),
      pairs,
      inStream,
    ),
    rewards,
    related,
    now,
  });
}

const kinds = (rows: TransferRow[]) => rows.map((r) => `${r.kind}:${r.id}`);

describe("groupTransfers", () => {
  it("folds a two-way exchange into one trade at its newest transfer", () => {
    const sent = transfer("s1", 0, OWNER, ALICE);
    const got1 = transfer("r1", 3, ALICE, OWNER);
    const got2 = transfer("r2", 5, ALICE, OWNER);
    const rows = group([got2, got1, sent]);

    expect(kinds(rows)).toEqual(["trade:r2"]);
    const [trade] = rows;
    expect(trade?.kind === "trade" && [trade.sent.length, trade.received.length]).toEqual([1, 2]);
  });

  it("keeps transfers more than 15 minutes apart as separate rows", () => {
    const rows = group([transfer("r1", 40, ALICE, OWNER), transfer("s1", 0, OWNER, ALICE)]);
    expect(kinds(rows)).toEqual(["received:r1", "sent:s1"]);
  });

  it("chains a batch through gaps under 15 minutes each", () => {
    const rows = group([
      transfer("r3", 28, ALICE, OWNER),
      transfer("r2", 14, ALICE, OWNER),
      transfer("r1", 0, ALICE, OWNER),
    ]);
    expect(kinds(rows)).toEqual(["received:r3"]);
  });

  it("skips a trade transfer whose newer half rendered on an earlier page", () => {
    const newer = transfer("r1", 5, ALICE, OWNER);
    const older = transfer("s1", 0, OWNER, ALICE);
    const rows = group([older], { related: [newer, older] });
    expect(rows).toEqual([]);
  });

  it("anchors at the newest transfer matching the filter", () => {
    const got = transfer("r1", 5, ALICE, OWNER);
    const sent = transfer("s1", 0, OWNER, ALICE);
    // only the sent transfer passes the active collection filter
    const rows = group([sent], {
      related: [got, sent],
      inStream: new Set(["s1"]),
    });
    expect(kinds(rows)).toEqual(["trade:s1"]);
  });

  it("puts spin rewards inside their spin and hides them as mints", () => {
    const spin = transfer("spin", 0, OWNER, Addresses.SPIN);
    const reward = transfer("reward", 0.25, Addresses.NULL, OWNER);
    const purchase = transfer("buy", 30, Addresses.NULL, OWNER);
    const rows = group([purchase, reward, spin], {
      rewards: new Map([["spin", reward]]),
    });

    expect(kinds(rows)).toEqual(["mint:buy", "spin:spin"]);
    const spinRow = rows[1];
    expect(spinRow?.kind === "spin" && spinRow.outcome).toBe("success");
  });

  it("folds mints within 15 seconds of each other into one row at the newest", () => {
    // 12 seconds apart, then 18
    const mint1 = transfer("m1", 0, Addresses.NULL, OWNER);
    const mint2 = transfer("m2", 0.2, Addresses.NULL, OWNER);
    const mint3 = transfer("m3", 0.4, Addresses.NULL, OWNER);
    const later = transfer("m4", 0.7, Addresses.NULL, OWNER);
    const rows = group([later, mint3, mint2, mint1]);

    expect(kinds(rows)).toEqual(["mint:m4", "mint:m3"]);
    const batch = rows[1];
    expect(batch?.kind === "mint" && batch.objekts.map((t) => t.transfer.id)).toEqual([
      "m1",
      "m2",
      "m3",
    ]);
  });

  it("skips a mint whose batch rendered on an earlier page", () => {
    const newer = transfer("m2", 0, Addresses.NULL, OWNER);
    const older = transfer("m1", 0, Addresses.NULL, OWNER);
    expect(group([older], { related: [newer, older] })).toEqual([]);
  });

  it("keeps a spin reward out of a mint batch", () => {
    const spin = transfer("spin", 0, OWNER, Addresses.SPIN);
    const reward = transfer("reward", 0.25, Addresses.NULL, OWNER);
    const purchase = transfer("buy", 0.25, Addresses.NULL, OWNER);
    const rows = group([purchase, reward, spin], {
      related: [purchase, spin],
      rewards: new Map([["spin", reward]]),
    });

    expect(kinds(rows)).toEqual(["mint:buy", "spin:spin"]);
    const mint = rows[0];
    expect(mint?.kind === "mint" && mint.objekts.length).toBe(1);
  });

  it("lists a reward on its own when the filters leave its spin out", () => {
    const spin = transfer("spin", 0, OWNER, Addresses.SPIN);
    const reward = transfer("reward", 0.25, Addresses.NULL, OWNER);
    const rows = group([reward], {
      related: [spin, reward],
      inStream: new Set(["reward"]),
      rewards: new Map([["spin", reward]]),
    });
    expect(kinds(rows)).toEqual(["mint:reward"]);
  });

  it("marks a spin without a reward pending, then failed", () => {
    const spin = transfer("spin", 0, OWNER, Addresses.SPIN);
    const outcome = (now: number) => {
      const [row] = group([spin], { now });
      return row?.kind === "spin" ? row.outcome : null;
    };

    expect(outcome(BASE + 30_000)).toBe("pending");
    expect(outcome(BASE + 5 * 60_000)).toBe("fail");
  });
});

describe("tradedIds", () => {
  it("covers every transfer in a chain that went both ways", () => {
    const transfers = [
      transfer("s1", 0, OWNER, ALICE),
      transfer("s2", 14, OWNER, ALICE),
      transfer("r1", 28, ALICE, OWNER),
      transfer("s3", 0, OWNER, BOB),
    ];
    const traded = tradedIds(OWNER, chainTransfers(OWNER, transfers));
    expect([...traded].toSorted()).toEqual(["r1", "s1", "s2"]);
  });
});

describe("unfinishedChains", () => {
  const at = (minute: number) => BASE + minute * 60_000;
  const unfinished = (
    transfers: TransferObjekt[],
    ranges: { lo: number; hi: number }[],
    page = transfers,
  ) => unfinishedChains(OWNER, page, chainTransfers(OWNER, transfers), ranges);

  it("leaves a chain with a full gap of read time on both sides", () => {
    const transfers = [transfer("s1", 0, OWNER, ALICE), transfer("r1", 10, ALICE, OWNER)];
    expect(unfinished(transfers, [{ lo: at(-15), hi: at(25) }])).toEqual([]);
  });

  it("finds a chain that could continue past either edge", () => {
    const older = [transfer("s1", 0, OWNER, ALICE)];
    const newer = [transfer("r1", 20, BOB, OWNER)];
    expect(unfinished([...older, ...newer], [{ lo: at(-14), hi: at(34) }])).toEqual([
      { counterparty: ALICE, oldest: at(0), newest: at(0) },
      { counterparty: BOB, oldest: at(20), newest: at(20) },
    ]);
  });

  it("finds a chain spanning two ranges, which may skip transfers between", () => {
    const transfers = [transfer("s1", 0, OWNER, ALICE), transfer("r1", 14, ALICE, OWNER)];
    const ranges = [
      { lo: at(-30), hi: at(5) },
      { lo: at(10), hi: at(40) },
    ];
    expect(unfinished(transfers, ranges)).toEqual([
      { counterparty: ALICE, oldest: at(0), newest: at(14) },
    ]);
  });

  it("ignores chains without one of the page's transfers", () => {
    const onPage = transfer("s1", 30, OWNER, ALICE);
    const offPage = transfer("r1", 0, BOB, OWNER);
    expect(unfinished([onPage, offPage], [{ lo: at(-5), hi: at(45) }], [onPage])).toEqual([]);
  });

  it("ignores mints, burns and spins", () => {
    const transfers = [
      transfer("mint", 0, Addresses.NULL, OWNER),
      transfer("burn", 1, OWNER, Addresses.NULL),
      transfer("spin", 2, OWNER, Addresses.SPIN),
    ];
    expect(unfinished(transfers, [{ lo: at(0), hi: at(2) }])).toEqual([]);
  });
});

describe("pairSpins", () => {
  const CREAM02 = { artist: "triples", season: "Cream02", class: "First" };
  const spinAt = (id: string, second: number, collection = CREAM02) => ({
    ...transfer(id, second / 60, OWNER, Addresses.SPIN),
    collection,
  });
  const mintAt = (id: string, second: number, collection = CREAM02) => ({
    ...transfer(id, second / 60, Addresses.NULL, OWNER),
    collection,
  });

  it("pairs each spin with the first mint shortly after it", () => {
    const pairs = pairSpins(
      [spinAt("s1", 0), spinAt("s2", 30)],
      [mintAt("m1", 15), mintAt("m2", 46)],
    );
    expect([...pairs]).toEqual([
      ["s1", "m1"],
      ["s2", "m2"],
    ]);
  });

  it("leaves a failed spin unpaired when the next spin wins", () => {
    const pairs = pairSpins([spinAt("lost", 0), spinAt("won", 30)], [mintAt("m1", 45)]);
    expect([...pairs]).toEqual([["won", "m1"]]);
  });

  it("ignores mints sooner than the reward delay or past the window", () => {
    const pairs = pairSpins(
      [spinAt("s1", 0), spinAt("s2", 300)],
      [mintAt("same-moment", 301), mintAt("late", 500)],
    );
    expect(pairs.size).toBe(0);
  });

  it("skips mints from another artist or season", () => {
    const pairs = pairSpins(
      [spinAt("s1", 0)],
      [
        mintAt("other-artist", 10, { ...CREAM02, artist: "artms" }),
        mintAt("other-season", 20, { ...CREAM02, season: "Binary02" }),
        mintAt("m1", 30),
      ],
    );
    expect([...pairs]).toEqual([["s1", "m1"]]);
  });

  it("skips a mint of a class no spin mints", () => {
    const pairs = pairSpins(
      [spinAt("s1", 0)],
      [mintAt("double", 10, { ...CREAM02, class: "Double" })],
    );
    expect(pairs.size).toBe(0);
  });

  it("keeps a spin's reward when the next spin is in another season", () => {
    const atom02 = { ...CREAM02, season: "Atom02" };
    const pairs = pairSpins(
      [spinAt("s1", 0, atom02), spinAt("s2", 5)],
      [mintAt("m1", 10, atom02), mintAt("m2", 12)],
    );
    expect([...pairs]).toEqual([
      ["s1", "m1"],
      ["s2", "m2"],
    ]);
  });
});
