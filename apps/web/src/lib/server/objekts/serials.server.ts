import { indexer } from "@/lib/server/db/indexer";
import { objekts } from "@apollo/database/indexer/schema";
import { inArray } from "drizzle-orm";
import { isReprint } from "./reprints.server";

/**
 * Fetch each token's serial from the indexer, and whether it is a reprint, by token id.
 */
export async function fetchSerials(tokenIds: string[]) {
  if (tokenIds.length === 0) {
    return new Map<string, { serial: number; isReprint: boolean }>();
  }

  const result = await indexer
    .select({ id: objekts.id, serial: objekts.serial, isReprint: isReprint(objekts.id) })
    .from(objekts)
    .where(inArray(objekts.id, tokenIds));

  return new Map(result.map(({ id, ...copy }) => [id, copy]));
}
