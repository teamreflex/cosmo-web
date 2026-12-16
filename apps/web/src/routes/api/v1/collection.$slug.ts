import { verifyRequestApiKey } from "@/lib/server/api-key.server";
import { getCollection } from "@/lib/server/public-api.server";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/collection/$slug")({
  server: {
    handlers: {
      /**
       * Look up a collection by its slug, with its images, copy counts, event and listing prices.
       */
      GET: async ({ request, params }) => {
        if (!(await verifyRequestApiKey(request))) {
          return Response.json(
            { error: "invalid authorization" },
            { status: 401 },
          );
        }

        // slugs are stored in lowercase
        const collection = await getCollection(params.slug.toLowerCase());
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
