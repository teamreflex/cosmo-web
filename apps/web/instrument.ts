import * as Sentry from "@sentry/bun";
import { isExpectedError } from "./src/lib/universal/errors/expected";
import { isMaskedError } from "./src/lib/universal/errors/masked";

/**
 * Skip Start notFound() "errors".
 */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- boundary predicate; thrown values are genuinely unknown
function isNotFoundSignal(value: unknown): boolean {
  return (
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- duck-typing the notFound() marker is the contract
    typeof value === "object" &&
    value !== null &&
    "isNotFound" in value &&
    value.isNotFound === true
  );
}

/**
 * Skip Start redirect() "errors", thrown as a 3xx Response.
 */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- boundary predicate; thrown values are genuinely unknown
function isRedirectSignal(value: unknown): boolean {
  return value instanceof Response && value.status >= 300 && value.status < 400;
}

if (process.env.VITE_SENTRY_DSN !== undefined) {
  console.log("[INFO] Initializing Sentry");
  Sentry.init({
    dsn: process.env.VITE_SENTRY_DSN,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: {
        request: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
        response: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
      },
      httpBodies: [],
      urlQueryParams: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
      genAI: { inputs: false, outputs: false },
      databaseQueryData: false,
      queues: false,
      graphQL: { document: false, variables: false },
    },
    debug: false,
    tracesSampleRate: 0,
    // how Start stops work on a request whose visitor left
    ignoreErrors: ["AbortError: The connection was closed."],
    beforeSend(event, hint) {
      if (
        isExpectedError(hint.originalException) ||
        // stands in for a failure its server function already reported
        isMaskedError(hint.originalException) ||
        isNotFoundSignal(hint.originalException) ||
        isRedirectSignal(hint.originalException)
      ) {
        return null;
      }
      return event;
    },
  });
}
