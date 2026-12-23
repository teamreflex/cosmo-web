import { Addresses } from "@apollo/util";
import type { Store } from "@subsquid/typeorm-store";
import { randomUUID } from "crypto";
import { In } from "typeorm";
import { ComoBalance } from "./model";
import type { ComoBalanceEvent } from "./parser";
import type { ProcessorContext } from "./processor";

const EXCLUDE = Object.values(Addresses);

// a chunk's balances, by balanceKey()
type Balances = Map<string, ComoBalance>;

/**
 * For the sake of not being able to mess this up.
 */
function balanceKey({ owner, tokenId }: { owner: string; tokenId: number }) {
  return `${owner}-${tokenId}`;
}

/**
 * Load the stored balances a chunk of COMO transfers changes, with one read
 * per artist's token.
 */
export async function loadBalances(
  ctx: ProcessorContext<Store>,
  events: ComoBalanceEvent[],
): Promise<Balances> {
  const balances: Balances = new Map();
  for (const [tokenId, transfers] of Map.groupBy(events, (event) => event.tokenId)) {
    const owners = new Set(transfers.flatMap(({ from, to }) => [from, to]));
    for (const address of EXCLUDE) {
      owners.delete(address);
    }

    const stored = await ctx.store.find(ComoBalance, {
      where: { tokenId, owner: In([...owners]) },
    });
    for (const balance of stored) {
      balances.set(balanceKey(balance), balance);
    }
  }
  return balances;
}

/**
 * Move a transfer's COMO between its parties' balances, creating the ones
 * that don't exist yet. System addresses hold no balance.
 */
export function applyTransfer(balances: Balances, event: ComoBalanceEvent) {
  if (EXCLUDE.includes(event.from) === false) {
    getBalance(balances, event.from, event.tokenId).amount -= event.value;
  }

  if (EXCLUDE.includes(event.to) === false) {
    getBalance(balances, event.to, event.tokenId).amount += event.value;
  }
}

function getBalance(balances: Balances, owner: string, tokenId: number) {
  const key = balanceKey({ owner, tokenId });
  const existing = balances.get(key);
  if (existing) {
    return existing;
  }

  const balance = new ComoBalance({
    id: randomUUID(),
    tokenId: tokenId,
    owner: owner,
    amount: BigInt(0),
  });
  balances.set(key, balance);
  return balance;
}
