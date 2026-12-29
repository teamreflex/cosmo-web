/**
 * Whether a live trade's deadline has passed, judged against the drain's
 * chain-time watermark rather than the clock. A transfer stamped before the
 * deadline but drained after it still counts, because the watermark only
 * reaches the deadline once that transfer has been drained. With no
 * watermark yet, nothing times out.
 */
export function isTimedOut(deadline: Date, watermark: Date | null) {
  return watermark !== null && deadline.getTime() <= watermark.getTime();
}

// how long a claimed listing's trade has to complete; posters can't change it
export const CLAIM_WINDOW = 48 * 60 * 60 * 1000;

// how long a pending offer, direct or on a listing, waits for an answer, judged by the database's clock
export const OFFER_WINDOW = 72 * 60 * 60 * 1000;

// how long after a listing is posted or bumped its poster must wait to bump it again, judged by the database's clock
export const BUMP_COOLDOWN = 24 * 60 * 60 * 1000;

// the most listings one poster can bump in any BUMP_WINDOW
export const MAX_BUMPS = 5;

/**
 * The span MAX_BUMPS counts over, judged by the database's clock. Never longer than BUMP_COOLDOWN,
 * because a listing keeps only its latest bump, so a longer count would miss earlier ones.
 */
export const BUMP_WINDOW = 8 * 60 * 60 * 1000;

/**
 * When a poster who has used all MAX_BUMPS gets one back, given their bumps in the last
 * BUMP_WINDOW, latest first. Null while they have one left.
 */
export function bumpLimitEnd(bumps: readonly Date[]) {
  const earliest = bumps[MAX_BUMPS - 1];
  return earliest === undefined ? null : new Date(earliest.getTime() + BUMP_WINDOW);
}

// the drain's row in `list_drain_cursor`, whose `chain_time` is the watermark
export const DRAIN_CURSOR_NAME = "outbox-drain";

// how many days a trade's chat messages outlive the trade's end
export const CHAT_RETENTION_DAYS = 14;

// how many days after a trade ends its parties can rate each other, closing as its chat is blanked
export const FEEDBACK_WINDOW_DAYS = CHAT_RETENTION_DAYS;

// the new deadlines staff can give a disputed trade, in hours
export const EXTEND_HOURS = [24, 48, 72] as const;

// how long after staff remind a party of a trade before they can remind them again
export const REMINDER_GAP_HOURS = 24;

/**
 * The deadline a disputed trade gets when staff extend it: the time it had
 * left when it was frozen, never less than none, plus the extension.
 */
export function extendedDeadline(
  deadline: Date,
  frozenAt: Date,
  now: Date,
  hours: (typeof EXTEND_HOURS)[number],
) {
  return new Date(
    now.getTime() + Math.max(0, deadline.getTime() - frozenAt.getTime()) + hours * 60 * 60 * 1000,
  );
}
