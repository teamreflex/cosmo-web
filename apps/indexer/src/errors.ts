import * as Sentry from "@sentry/bun";

type Failure = {
  // one per kind of failure, so every batch failing that way is one Sentry issue
  fingerprint: string;
  tag: string;
  extra: Parameters<typeof Sentry.setExtras>[0];
};

/**
 * Report an error that stops the batch and hand it back to be thrown. The
 * flush comes first because Subsquid exits on the way out and drops queued
 * events.
 */
export async function fatal(error: Error, failure: Failure) {
  Sentry.captureException(error, {
    level: "fatal",
    fingerprint: [failure.fingerprint],
    tags: { failure: failure.tag },
    extra: failure.extra,
  });
  await Sentry.flush(2000);
  return error;
}
