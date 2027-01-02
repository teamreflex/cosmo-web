import { auth } from "@/lib/server/auth.server";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/auth/jwks")({
  server: {
    handlers: {
      /**
       * Public keys for the chat tokens, fetched by apps/chat.
       * Called directly because `auth.handler()` rate limits by client IP,
       * and requests over the private network don't have one.
       */
      GET: () => auth.api.getJwks({ asResponse: true }),
    },
  },
});
