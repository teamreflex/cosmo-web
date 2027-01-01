import type { ValidArtist } from "@apollo/cosmo/types/common";
import { describe, expect, it } from "bun:test";
import type {
  GridCatalogRow,
  GridLedgerInput,
  GridMemberRef,
  GridOwnedRow,
  GridOwnedToken,
} from "../src/lib/universal/grid";
import {
  applyGridOverrides,
  buildGridLedger,
  computeMaxUnits,
  deficitsFor,
  excludeLockedTokens,
  lockedCountFor,
  sparesFor,
  summarizeGrid,
} from "../src/lib/universal/grid";

function catalogRow(
  season: string,
  member: string,
  className: string,
  collectionNo: string,
  members = [member],
): GridCatalogRow {
  const slug = `${season}-${member}-${collectionNo}`.toLowerCase();
  return {
    season,
    member,
    members,
    class: className,
    collectionNo,
    slug,
    frontImage: `https://cdn.test/${slug}/front`,
    frontImageVersion: null,
  };
}

function ownedRow(
  season: string,
  member: string,
  className: string,
  collectionNo: string,
  transferable: boolean,
  count = 1,
): GridOwnedRow {
  return {
    season,
    member,
    class: className,
    collectionNo,
    transferable,
    count,
  };
}

function token(
  season: string,
  member: string,
  collectionNo: string,
  tokenId: string,
  serial: number,
  transferable = false,
): GridOwnedToken {
  return { season, member, collectionNo, tokenId, serial, transferable };
}

function range(from: number, to: number): string[] {
  return Array.from({ length: to - from + 1 }, (_, i) => `${from + i}`);
}

/**
 * Catalog for a full 3-edition tripleS/artms season: First 101Z-120Z and the
 * standard Z-designation reward Specials.
 */
function fullSeasonCatalog(
  season: string,
  member: string,
  rewards = ["201", "202", "203", "204", "205", "206"],
): GridCatalogRow[] {
  return [
    ...range(101, 120).map((no) => catalogRow(season, member, "First", `${no}Z`)),
    ...rewards.map((no) => catalogRow(season, member, "Special", `${no}Z`)),
  ];
}

const memberRefs: GridMemberRef[] = [
  { name: "SeoYeon", alias: "S1", sortOrder: 1 },
  { name: "JinSoul", alias: "JinSoul", sortOrder: 3 },
  { name: "HeeJin", alias: "HeeJin", sortOrder: 1 },
  { name: "Choerry", alias: "Choerry", sortOrder: 5 },
  { name: "DoHun", alias: "id1", sortOrder: 1 },
  { name: "HeeJu", alias: "id2", sortOrder: 2 },
  { name: "TaeIn", alias: "id4", sortOrder: 3 },
];

function build(input: Partial<GridLedgerInput> & { artist: ValidArtist }) {
  return buildGridLedger({
    catalog: [],
    owned: [],
    sourceTokens: [],
    memberOrder: memberRefs,
    ...input,
  });
}

describe("buildGridLedger", () => {
  it("derives all three editions for a full season and computes pools", () => {
    const ledger = build({
      artist: "tripleS",
      catalog: fullSeasonCatalog("Atom02", "SeoYeon"),
      owned: [
        ...range(101, 108).map((no) => ownedRow("Atom02", "SeoYeon", "First", `${no}Z`, true)),
        ownedRow("Atom02", "SeoYeon", "First", "109Z", true, 2),
      ],
    });

    expect(ledger.members).toHaveLength(1);
    expect(ledger.units).toBeNull();

    const seasons = ledger.members[0]?.seasons;
    expect(seasons).toHaveLength(1);

    const editions = seasons?.[0]?.editions ?? [];
    expect(editions.map((e) => e.edition)).toEqual([1, 2, 3]);
    expect(editions[0]?.numbers).toHaveLength(8);
    expect(editions[1]?.numbers).toHaveLength(8);
    expect(editions[2]?.numbers).toHaveLength(4);

    expect(editions[0]?.completable).toBe(1);
    expect(editions[0]?.rewards.map((r) => r.collectionNo)).toEqual(["201", "202"]);
    expect(editions[1]?.completable).toBe(0);
    expect(editions[1]?.numbers.find((n) => n.collectionNo === "109")?.usable).toBe(2);
  });

  it("emits only the first edition when the catalog has a single edition", () => {
    const ledger = build({
      artist: "tripleS",
      catalog: [
        ...range(101, 108).map((no) => catalogRow("Cream02", "SeoYeon", "First", `${no}Z`)),
        catalogRow("Cream02", "SeoYeon", "Special", "201Z"),
        catalogRow("Cream02", "SeoYeon", "Special", "202Z"),
      ],
      owned: [ownedRow("Cream02", "SeoYeon", "First", "101Z", true)],
    });

    const editions = ledger.members[0]?.seasons[0]?.editions ?? [];
    expect(editions.map((e) => e.edition)).toEqual([1]);
  });

  it("uses the Atom01 reward exception for tripleS only", () => {
    const catalog = fullSeasonCatalog("Atom01", "SeoYeon", [
      "201",
      "202",
      "216",
      "217",
      "218",
      "219",
    ]);
    const owned = [ownedRow("Atom01", "SeoYeon", "First", "101Z", true)];

    const triples = build({ artist: "tripleS", catalog, owned });
    const editions = triples.members[0]?.seasons[0]?.editions ?? [];
    expect(editions[1]?.rewards.map((r) => r.collectionNo)).toEqual(["216", "217"]);
    expect(editions[2]?.rewards.map((r) => r.collectionNo)).toEqual(["218", "219"]);

    // artms Atom01 uses the standard numbering
    const artmsCatalog = fullSeasonCatalog("Atom01", "HeeJin");
    const artms = build({
      artist: "artms",
      catalog: artmsCatalog,
      owned: [ownedRow("Atom01", "HeeJin", "First", "101Z", true)],
    });
    const artmsEditions = artms.members[0]?.seasons[0]?.editions ?? [];
    expect(artmsEditions[1]?.rewards.map((r) => r.collectionNo)).toEqual(["203", "204"]);
  });

  it("pools A and Z variants together and prefers the Z slug", () => {
    const ledger = build({
      artist: "tripleS",
      catalog: [
        ...range(101, 108).map((no) => catalogRow("Atom02", "SeoYeon", "First", `${no}Z`)),
        catalogRow("Atom02", "SeoYeon", "First", "101A"),
      ],
      owned: [
        ownedRow("Atom02", "SeoYeon", "First", "101Z", true),
        ownedRow("Atom02", "SeoYeon", "First", "101A", true, 2),
        ownedRow("Atom02", "SeoYeon", "First", "101A", false),
      ],
    });

    const pool = ledger.members[0]?.seasons[0]?.editions[0]?.numbers.find(
      (n) => n.collectionNo === "101",
    );
    expect(pool?.usable).toBe(3);
    expect(pool?.total).toBe(4);
    expect(pool?.slug).toBe("atom02-seoyeon-101z");
  });

  it("scales deficits to a multi-grid target via deficitsFor", () => {
    const ledger = build({
      artist: "tripleS",
      catalog: fullSeasonCatalog("Atom02", "SeoYeon"),
      owned: [
        ownedRow("Atom02", "SeoYeon", "First", "101Z", true, 2),
        ownedRow("Atom02", "SeoYeon", "First", "102Z", true, 1),
      ],
    });

    const numbers = ledger.members[0]?.seasons[0]?.editions[0]?.numbers ?? [];
    const deficits = deficitsFor(numbers, 2);

    expect(deficits).toHaveLength(7);
    expect(deficits.find((d) => d.collectionNo === "101")).toBeUndefined();
    expect(deficits.find((d) => d.collectionNo === "102")?.needed).toBe(1);
    expect(deficits.find((d) => d.collectionNo === "103")?.needed).toBe(2);
    expect(deficitsFor(numbers, 1)).toHaveLength(6);
  });

  it("counts Z-designation rewards regardless of transferability, ignoring A copies", () => {
    const ledger = build({
      artist: "tripleS",
      catalog: fullSeasonCatalog("Atom02", "SeoYeon"),
      owned: [
        ownedRow("Atom02", "SeoYeon", "Special", "201Z", true, 1),
        ownedRow("Atom02", "SeoYeon", "Special", "201Z", false, 2),
        ownedRow("Atom02", "SeoYeon", "Special", "201A", true, 5),
      ],
    });

    const rewards = ledger.members[0]?.seasons[0]?.editions[0]?.rewards;
    expect(rewards?.[0]?.owned).toBe(3);
    expect(rewards?.[1]?.owned).toBe(0);
    expect(rewards?.[0]?.collection?.slug).toBe("atom02-seoyeon-201z");
  });

  it("does not make a season relevant from event Specials alone", () => {
    const ledger = build({
      artist: "tripleS",
      catalog: [
        ...fullSeasonCatalog("Divine01", "SeoYeon"),
        catalogRow("Divine01", "SeoYeon", "Special", "207Z"),
      ],
      owned: [ownedRow("Divine01", "SeoYeon", "Special", "207Z", true, 4)],
    });

    expect(ledger.members).toHaveLength(0);
  });

  it("drops member/season groups with no relevant owned objekts", () => {
    const ledger = build({
      artist: "tripleS",
      catalog: [
        ...fullSeasonCatalog("Atom02", "SeoYeon"),
        ...fullSeasonCatalog("Atom02", "JinSoul"),
        ...fullSeasonCatalog("Binary02", "SeoYeon"),
      ],
      owned: [ownedRow("Atom02", "SeoYeon", "First", "101Z", true)],
    });

    expect(ledger.members).toHaveLength(1);
    expect(ledger.members[0]?.member).toBe("SeoYeon");
    expect(ledger.members[0]?.seasons.map((s) => s.season)).toEqual(["Atom02"]);
  });

  it("sorts members by canonical order and seasons newest first", () => {
    const ledger = build({
      artist: "artms",
      catalog: [
        ...fullSeasonCatalog("Atom01", "Choerry"),
        ...fullSeasonCatalog("Binary01", "Choerry"),
        ...fullSeasonCatalog("Atom01", "HeeJin"),
      ],
      owned: [
        ownedRow("Atom01", "Choerry", "First", "101Z", true),
        ownedRow("Binary01", "Choerry", "First", "101Z", true),
        ownedRow("Atom01", "HeeJin", "First", "101Z", true),
      ],
    });

    expect(ledger.members.map((member) => member.member)).toEqual(["HeeJin", "Choerry"]);
    expect(ledger.members[1]?.seasons.map((s) => s.season)).toEqual(["Binary01", "Atom01"]);
  });

  it("attaches non-transferable tokens to their number pool sorted by serial", () => {
    const ledger = build({
      artist: "tripleS",
      catalog: fullSeasonCatalog("Atom02", "SeoYeon"),
      owned: [ownedRow("Atom02", "SeoYeon", "First", "101Z", false, 2)],
      sourceTokens: [
        token("Atom02", "SeoYeon", "101A", "9002", 42),
        token("Atom02", "SeoYeon", "101Z", "9001", 7),
      ],
    });

    const pool = ledger.members[0]?.seasons[0]?.editions[0]?.numbers.find(
      (n) => n.collectionNo === "101",
    );
    expect(pool?.usable).toBe(0);
    expect(pool?.nonTransferable).toEqual([
      { tokenId: "9001", serial: 7, collectionNo: "101Z" },
      { tokenId: "9002", serial: 42, collectionNo: "101A" },
    ]);
  });

  it("names every collection pooled into a number, the Z one first", () => {
    const ledger = build({
      artist: "tripleS",
      catalog: [
        catalogRow("Atom02", "SeoYeon", "First", "101A"),
        ...fullSeasonCatalog("Atom02", "SeoYeon"),
      ],
      owned: [ownedRow("Atom02", "SeoYeon", "First", "101A", true)],
    });

    const [pool, other] = ledger.members[0]?.seasons[0]?.editions[0]?.numbers ?? [];
    expect(pool?.slug).toBe("atom02-seoyeon-101z");
    expect(pool?.slugs).toEqual(["atom02-seoyeon-101z", "atom02-seoyeon-101a"]);
    expect(other?.slugs).toEqual(["atom02-seoyeon-102z"]);
  });
});

describe("idntt units", () => {
  const idnttCatalog = [
    ...["DoHun", "HeeJu", "TaeIn"].flatMap((member) => [
      ...range(101, 108).map((no) => catalogRow("Summer25", member, "Basic", `${no}Z`)),
      catalogRow("Summer25", member, "Special", "301Z"),
      catalogRow("Summer25", member, "Special", "302Z"),
    ]),
    catalogRow("Summer25", "id1 X id2", "Unit", "401Z"),
    catalogRow("Summer25", "id1 X id4", "Unit", "401Z"),
    catalogRow("Summer25", "id2 X id4", "Unit", "401Z"),
  ];

  it("builds capacities, pairs, and maxUnits from both reward specials", () => {
    const ledger = build({
      artist: "idntt",
      catalog: idnttCatalog,
      owned: [
        // DoHun: 3 of 301Z but 2 of 302Z, so 2 Special Grids
        ownedRow("Summer25", "DoHun", "Special", "301Z", true, 3),
        ownedRow("Summer25", "DoHun", "Special", "302Z", true, 2),
        // HeeJu: 1 Special Grid, and a non-transferable copy of each to keep
        ownedRow("Summer25", "HeeJu", "Special", "301Z", true, 1),
        ownedRow("Summer25", "HeeJu", "Special", "302Z", true, 1),
        ownedRow("Summer25", "HeeJu", "Special", "301Z", false, 1),
        ownedRow("Summer25", "HeeJu", "Special", "302Z", false, 1),
        // TaeIn: no 302Z, so no Special Grid
        ownedRow("Summer25", "TaeIn", "Special", "301Z", true, 4),
        // owned unit for DoHun X HeeJu
        ownedRow("Summer25", "id1 X id2", "Unit", "401Z", false, 1),
      ],
    });

    expect(ledger.units).toHaveLength(1);
    const season = ledger.units?.[0];
    expect(season?.season).toBe("Summer25");

    const doHun = season?.capacities.find((c) => c.member === "DoHun");
    expect(doHun?.specialGrids).toBe(2);
    expect(doHun?.spareSpecialGrids).toBe(1);
    expect(doHun?.ownedUnits).toBe(1);

    const heeJu = season?.capacities.find((c) => c.member === "HeeJu");
    expect(heeJu?.specialGrids).toBe(1);
    expect(heeJu?.spareSpecialGrids).toBe(1);

    expect(season?.maxUnits).toBe(1);

    const pairs = new Map(season?.pairs.map((p) => [p.members.join("+"), p]) ?? []);
    expect(pairs.get("DoHun+HeeJu")?.owned).toBe(1);
    expect(pairs.get("DoHun+HeeJu")?.achievable).toBe(true);
    expect(pairs.get("DoHun+TaeIn")?.achievable).toBe(false);
    expect(pairs.get("HeeJu+TaeIn")?.achievable).toBe(false);
  });

  it("only counts units between members who pair up", () => {
    const specials = (member: string, count: number) =>
      ["301Z", "302Z"].map((no) => ownedRow("Autumn26", member, "Special", no, true, count));
    const ledger = build({
      artist: "idntt",
      catalog: [
        catalogRow("Autumn26", "id1 x id14", "Unit", "401Z"),
        catalogRow("Autumn26", "id2 x id12", "Unit", "401Z"),
      ],
      owned: [...specials("DoHun", 3), ...specials("HeeJu", 3), ...specials("id14", 1)],
    });

    // DoHun and HeeJu have partners of their own, so only DoHun's one with id14 can be made
    expect(ledger.units?.[0]?.maxUnits).toBe(1);
  });

  it("falls back to the raw alias when a member reference is missing", () => {
    const ledger = build({
      artist: "idntt",
      catalog: [...idnttCatalog, catalogRow("Summer25", "id1 X id99", "Unit", "401Z")],
      owned: [ownedRow("Summer25", "id1 X id99", "Unit", "401Z", false, 1)],
    });

    const pair = ledger.units?.[0]?.pairs.find((p) => p.members.includes("id99"));
    expect(pair?.members).toEqual(["DoHun", "id99"]);
  });

  it("reads an alias two members have had from the unit's own members", () => {
    const ledger = (memberOrder: GridMemberRef[]) =>
      build({
        artist: "idntt",
        catalog: [
          catalogRow("Autumn26", "id1 x id6", "Unit", "401Z", ["DoHun", "JuHo", "id1 x id6"]),
          // COSMO names nobody on a unit whose member it hasn't announced
          catalogRow("Cool27", "id1 x id6", "Unit", "401Z"),
        ],
        owned: [
          ownedRow("Autumn26", "id1 x id6", "Unit", "401Z", false),
          ownedRow("Cool27", "id1 x id6", "Unit", "401Z", false),
        ],
        memberOrder,
      }).units?.map((unit) => unit.pairs[0]?.members);

    const juHo = { name: "JuHo", alias: "id6", sortOrder: 6 };
    expect(ledger([...memberRefs, juHo])).toEqual([
      ["DoHun", "id6"],
      ["DoHun", "JuHo"],
    ]);
    expect(ledger([...memberRefs, juHo, { ...juHo, name: "NewMember" }])).toEqual([
      ["DoHun", "NewMember"],
      ["DoHun", "JuHo"],
    ]);
  });

  it("uses idntt rewards 301/302 on the Basic edition", () => {
    const ledger = build({
      artist: "idntt",
      catalog: idnttCatalog,
      owned: [ownedRow("Summer25", "DoHun", "Basic", "101Z", true)],
    });

    const editions = ledger.members[0]?.seasons[0]?.editions ?? [];
    expect(editions.map((e) => e.edition)).toEqual([1]);
    expect(editions[0]?.rewards.map((r) => r.collectionNo)).toEqual(["301", "302"]);
  });
});

describe("applyGridOverrides", () => {
  const input: GridLedgerInput = {
    artist: "tripleS",
    catalog: fullSeasonCatalog("Atom02", "SeoYeon"),
    owned: [
      ...range(102, 108).map((no) => ownedRow("Atom02", "SeoYeon", "First", `${no}Z`, true)),
      ownedRow("Atom02", "SeoYeon", "First", "101Z", false),
    ],
    sourceTokens: [token("Atom02", "SeoYeon", "101Z", "9001", 7)],
    memberOrder: memberRefs,
  };

  const edition = buildGridLedger(input).members[0]?.seasons[0]?.editions[0];
  if (!edition) throw new Error("expected an edition");

  it("counts included tokens as usable and recomputes completion", () => {
    expect(edition.completable).toBe(0);
    expect(edition.deficits).toEqual([
      { collectionNo: "101", slug: "atom02-seoyeon-101z", needed: 1 },
    ]);

    const after = applyGridOverrides(edition, new Set(["9001"]));
    expect(after.completable).toBe(1);
    expect(after.numbers.find((n) => n.collectionNo === "101")?.usable).toBe(1);
    expect(after.deficits).toHaveLength(8);
  });

  it("ignores unknown token ids", () => {
    expect(applyGridOverrides(edition, new Set(["nope"])).completable).toBe(0);
  });
});

describe("summarizeGrid", () => {
  it("counts each member and season from owned counts alone", () => {
    const summary = summarizeGrid(
      build({
        artist: "artms",
        catalog: [
          ...fullSeasonCatalog("Atom01", "HeeJin"),
          ...fullSeasonCatalog("Atom02", "HeeJin"),
        ],
        owned: [
          // Atom02: the 1st edition twice over, one number of the 2nd, and one reward
          ...range(101, 108).map((no) => ownedRow("Atom02", "HeeJin", "First", `${no}Z`, true, 2)),
          ownedRow("Atom02", "HeeJin", "First", "109Z", true),
          ownedRow("Atom02", "HeeJin", "Special", "201Z", false),
          // Atom01: a copy that can't be used, and the 3rd edition once
          ownedRow("Atom01", "HeeJin", "First", "101Z", false),
          ...range(117, 120).map((no) => ownedRow("Atom01", "HeeJin", "First", `${no}Z`, true)),
        ],
      }),
    );

    expect(summary.members).toEqual([
      {
        member: "HeeJin",
        completable: 3,
        specials: 1,
        seasons: [
          {
            season: "Atom02",
            completable: 2,
            held: 9,
            numbers: 20,
            specials: 1,
          },
          {
            season: "Atom01",
            completable: 1,
            held: 4,
            numbers: 20,
            specials: 0,
          },
        ],
      },
    ]);
  });
});

describe("excludeLockedTokens", () => {
  const input: GridLedgerInput = {
    artist: "tripleS",
    catalog: fullSeasonCatalog("Atom02", "SeoYeon"),
    owned: range(101, 108).map((no) => ownedRow("Atom02", "SeoYeon", "First", `${no}Z`, true)),
    sourceTokens: range(101, 108).map((no, i) =>
      token("Atom02", "SeoYeon", `${no}Z`, `${1000 + i}`, i, true),
    ),
    memberOrder: memberRefs,
  };

  it("holds locked copies back from usable and recomputes completion", () => {
    const edition = buildGridLedger(input).members[0]?.seasons[0]?.editions[0];
    if (!edition) throw new Error("expected an edition");
    expect(edition.completable).toBe(1);

    // lock the transferable copy backing number 101 (token id 1000)
    const excluded = excludeLockedTokens(edition, new Set([1000]));
    expect(excluded.completable).toBe(0);
    expect(excluded.numbers.find((n) => n.collectionNo === "101")?.usable).toBe(0);
    // untouched pools keep their usable copy
    expect(excluded.numbers.find((n) => n.collectionNo === "102")?.usable).toBe(1);
  });

  it("counts locked candidates, ignoring unknown ids", () => {
    const edition = buildGridLedger(input).members[0]?.seasons[0]?.editions[0];
    if (!edition) throw new Error("expected an edition");
    expect(lockedCountFor(edition, new Set([1000, 1001]))).toBe(2);
    expect(lockedCountFor(edition, new Set([9999]))).toBe(0);
  });
});

describe("sparesFor", () => {
  // a 3rd edition holding 117 five times, 118 twice, 119 once and 120 never
  const copies = { "117": 5, "118": 2, "119": 1 };
  const edition = buildGridLedger({
    artist: "artms",
    catalog: fullSeasonCatalog("Atom02", "HeeJin"),
    owned: Object.entries(copies).map(([no, count]) =>
      ownedRow("Atom02", "HeeJin", "First", `${no}Z`, true, count),
    ),
    // a token's id is its number then its serial
    sourceTokens: Object.entries(copies).flatMap(([no, count]) =>
      range(1, count).map((serial) =>
        token("Atom02", "HeeJin", `${no}Z`, no + serial, Number(serial), true),
      ),
    ),
    memberOrder: memberRefs,
  }).members[0]?.seasons[0]?.editions[2];
  if (!edition) throw new Error("expected a 3rd edition");

  const spares = (target: number, held: number[], limit: number) =>
    sparesFor(edition.numbers, target, new Set(held), limit).map((spare) => spare.tokenId);

  it("spares what a pool holds beyond the target, highest serial first", () => {
    expect(spares(2, [], 10)).toEqual(["1175", "1174", "1173"]);
  });

  it("keeps held copies as the grid's own", () => {
    expect(spares(2, [1175, 1174, 1173], 10)).toEqual(["1172", "1171"]);
  });

  it("takes from the pool with the most to spare under the limit", () => {
    expect(spares(1, [], 4)).toEqual(["1175", "1174", "1173", "1172"]);
  });
});

describe("computeMaxUnits", () => {
  it("bounds units by pairing capacity", () => {
    expect(computeMaxUnits([5])).toBe(0);
    expect(computeMaxUnits([2, 2, 2])).toBe(3);
    expect(computeMaxUnits([5, 1, 1])).toBe(2);
  });
});
