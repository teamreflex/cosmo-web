import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/v1/$")({
  server: {
    handlers: {
      /**
       * Answer a path no other route takes, which would otherwise get the website's 404 page.
       */
      ANY: () => Response.json({ error: "not found" }, { status: 404 }),
    },
  },
});
