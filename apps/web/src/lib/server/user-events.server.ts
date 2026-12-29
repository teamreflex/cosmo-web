import { redis } from "@/lib/server/cache.server";
import { USER_EVENTS_CHANNEL } from "@apollo/auth/events";
import type { UserEvent } from "@apollo/auth/events";
import { captureException } from "@sentry/bun";

/**
 * Announce a staff change to an account, or an ended session, on the
 * `user-events` channel. A Redis failure is reported instead of thrown,
 * because what it announces is already saved.
 */
export async function publishUserEvent(event: UserEvent) {
  await redis.publish(USER_EVENTS_CHANNEL, JSON.stringify(event)).catch(captureException);
}
