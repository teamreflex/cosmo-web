import { verifyRequestApiKey } from "@/lib/server/api-key.server";
import {
  artistSchema,
  getCollectionCopies,
} from "@/lib/server/public-api.server";
import { createFileRoute } from "@tanstack/react-router";
import * as z from "zod";

const schema = z.object({
  artist: artistSchema,
  season: z.string().min(1),
  collectionNo: z.string().min(1).toUpperCase(),
});

export const Route = createFileRoute("/api/v1/collection-copies")({
  server: {
    handlers: {
      /**
       * Count copies of a collection number per member.
       */
      GET: async ({ request }) => {
        if (!(await verifyRequestApiKey(request))) {
          return Response.json(
            { error: "invalid authorization" },
            { status: 401 },
          );
        }

        const parsed = schema.safeParse(
          Object.fromEntries(new URL(request.url).searchParams),
        );
        if (!parsed.success) {
          return Response.json(
            { error: "validation error", details: parsed.error.issues },
            { status: 422 },
          );
        }

        const copies = await getCollectionCopies(parsed.data);
        if (!copies) {
          return Response.json(
            { error: "collection not found" },
            { status: 404 },
          );
        }

        return Response.json(copies);
      },
    },
  },
});
