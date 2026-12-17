import { fetchOwnedGroupsPage } from "@/lib/server/objekts/owned-groups.server";
import { userCollectionBackendSchema } from "@/lib/universal/parsers";
import { createServerFn } from "@tanstack/react-start";

/**
 * Fetch a user's collection groups from the indexer with given filters.
 */
export const $fetchObjektsBlockchainGroups = createServerFn({ method: "GET" })
  .validator(userCollectionBackendSchema)
  .handler(({ data }) => fetchOwnedGroupsPage(data));
