import { artistSchema, getCollection } from "@/lib/server/3p/roy.server";
import { verifyRequestApiKey } from "@/lib/server/api-key.server";
import { createFileRoute } from "@tanstack/react-router";
import * as z from "zod";

const schema = z.object({
  artist: artistSchema,
  member: z.string().min(1),
  season: z.string().min(1),
  collectionNo: z.string().min(1).toUpperCase(),
});

export const Route = createFileRoute("/api/roy/collection")({
  server: {
    handlers: {
      /**
       * Look up a single collection with supply, last transfer, and metadata.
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

        const collection = await getCollection(parsed.data);
        if (!collection) {
          return Response.json(
            { error: "collection not found" },
            { status: 404 },
          );
        }

        return Response.json(collection);
      },
    },
  },
});
