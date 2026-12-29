import { verifyRequestApiKey } from "@/lib/server/api-key.server";
import {
  artistSchema,
  fetchTransferFeed,
  methodNotAllowed,
  transferCursorSchema,
} from "@/lib/server/public-api.server";
import { createFileRoute } from "@tanstack/react-router";
import * as z from "zod";

const schema = z.object({
  artist: artistSchema,
  since: z.iso
    .datetime({ offset: true })
    .transform((since) => new Date(since))
    .optional(),
  cursor: transferCursorSchema.optional(),
});

export const Route = createFileRoute("/api/v1/transfers")({
  server: {
    handlers: {
      /**
       * Page through an artist's transfers, oldest first, from a time or from after a cursor.
       */
      GET: async ({ request }) => {
        if (!(await verifyRequestApiKey(request))) {
          return Response.json({ error: "invalid authorization" }, { status: 401 });
        }

        const parsed = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
        if (!parsed.success) {
          return Response.json(
            { error: "validation error", details: parsed.error.issues },
            { status: 422 },
          );
        }

        return Response.json(await fetchTransferFeed(parsed.data));
      },
      ANY: methodNotAllowed("GET, HEAD"),
    },
  },
});
