import * as Sentry from "@sentry/bun";

type Failure = {
  // one per kind of failure, so every batch failing that way is one Sentry issue
  fingerprint: string;
  tag: string;
  extra: Parameters<typeof Sentry.setExtras>[0];
};

/**
 * Report an error that stops the batch and hand it back to be thrown.
 * Flushes first, because Subsquid exits on the way out and drops queued events.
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

/**
 * Run every item to the end before reporting, so one bad item and an outage can be told apart.
 * `failure` is the first rejection.
 */
export async function settleAll<Item, Value>(
  items: readonly Item[],
  run: (item: Item) => Promise<Value>,
) {
  const results = await Promise.allSettled(items.map(run));
  const fulfilled: { item: Item; value: Value }[] = [];
  const failed: Item[] = [];
  let failure: Error | undefined;

  for (const [index, item] of items.entries()) {
    const result = results[index];
    if (result?.status === "fulfilled") {
      fulfilled.push({ item, value: result.value });
    } else {
      failed.push(item);
      failure ??= result?.reason;
    }
  }

  return { fulfilled, failed, failure };
}
