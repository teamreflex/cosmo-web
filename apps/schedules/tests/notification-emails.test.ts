import { setCategoryEnabled } from "@apollo/trades/notifications";
import { describe, expect, it } from "bun:test";
import { isEmailable, planEmails } from "../src/notification-emails";

const NOW = new Date("2026-10-10T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

function ago(ms: number) {
  return new Date(NOW.getTime() - ms);
}

type Row = Parameters<typeof isEmailable>[0];
type Recipient = NonNullable<
  ReturnType<Parameters<typeof planEmails>[0]["recipients"]["get"]>
>;
type Offer = NonNullable<
  ReturnType<Parameters<typeof planEmails>[0]["offers"]["get"]>
>;
type Item = NonNullable<
  ReturnType<Parameters<typeof planEmails>[0]["items"]["get"]>
>[number];

// an unread offer @Kairu received a minute ago
function row(overrides: Partial<Row> = {}): Row {
  return {
    id: "received",
    userId: "kairu",
    type: "offer_received",
    createdAt: ago(60_000),
    readAt: null,
    actorId: "trader-b",
    offerId: "offer-1",
    ...overrides,
  };
}

// the emails for @Kairu's rows, all about one trade with trader B
function plan(
  rows: Row[],
  recipient: Partial<Recipient> = {},
  offer: Partial<Offer> = {},
  items: Item[] = [],
) {
  return planEmails({
    rows: rows.filter((claimed) => isEmailable(claimed, NOW)),
    recipients: new Map([
      [
        "kairu",
        {
          id: "kairu",
          email: "kairu@apollo.test",
          emailVerified: true,
          banned: false,
          banExpires: null,
          emailNotifications: 0,
          ...recipient,
        },
      ],
    ]),
    offers: new Map([
      [
        "offer-1",
        {
          id: "offer-1",
          status: "accepted",
          fromUserId: "trader-b",
          toUserId: "kairu",
          deadlineAt: null,
          expiresAt: null,
          cancelRequestedBy: null,
          parentId: null,
          fromName: "TraderB",
          toName: "Kairu",
          parentCounter: false,
          ...offer,
        },
      ],
    ]),
    items: new Map([["offer-1", items]]),
    objekts: new Map(),
    now: NOW,
    appUrl: (path) => `https://apollo.test${path}`,
    cdnUrl: "https://cdn.test",
  });
}

describe("isEmailable", () => {
  it.each([
    ["read", { readAt: NOW }],
    ["of a bell-only type", { type: "trade_completed" }],
    ["older than 24 hours", { createdAt: ago(DAY + 1) }],
  ] as const)("refuses a row that is %s", (_, overrides) => {
    expect(isEmailable(row(overrides), NOW)).toBe(false);
  });

  it("takes a row exactly 24 hours old", () => {
    expect(isEmailable(row({ createdAt: ago(DAY) }), NOW)).toBe(true);
  });

  it("takes a read row that staff sent", () => {
    expect(isEmailable(row({ type: "trade_reminder", readAt: NOW }), NOW)).toBe(
      true,
    );
  });
});

describe("planEmails", () => {
  it.each([
    ["has no verified email", { emailVerified: false }],
    ["is banned", { banned: true }],
    [
      "opted out of the row's type",
      { emailNotifications: setCategoryEnabled(0, "offers", false) },
    ],
  ] as const)("mails nothing to a recipient who %s", (_, recipient) => {
    expect(plan([row()], recipient)).toEqual([]);
  });

  it("orders one email's rows most urgent first, newest first within a type", () => {
    const [email, ...others] = plan([
      row({ createdAt: ago(1000) }),
      row({ id: "accepted-old", type: "offer_accepted", createdAt: ago(3000) }),
      row({ id: "accepted-new", type: "offer_accepted", createdAt: ago(2000) }),
    ]);

    expect(others).toEqual([]);
    expect(email?.to).toBe("kairu@apollo.test");
    expect(email?.rowIds).toEqual(["accepted-new", "accepted-old", "received"]);
    expect(email?.items.map((item) => item.id)).toEqual(email?.rowIds);
  });

  // a counter on a sale listing: the poster's one objekt for the claimer's $9.00
  const saleCounter: Item[] = [
    {
      offerId: "offer-1",
      sender: "from",
      kind: "objekt",
      tokenId: 1,
      amount: null,
      currency: null,
    },
    {
      offerId: "offer-1",
      sender: "to",
      kind: "payment",
      tokenId: null,
      amount: "9.00",
      currency: "USD",
    },
  ];

  /**
   * The poster is always the trade's `from` side and the claimer its `to`, whoever proposed the
   * counter, so the payment lands on the claimer's side either way.
   */
  it.each([
    [
      "the claimer the poster's",
      {
        fromUserId: "trader-b",
        toUserId: "kairu",
        fromName: "TraderB",
        toName: "Kairu",
      },
      "youSend",
      "youGet",
    ],
    [
      "the poster the claimer's",
      {
        fromUserId: "kairu",
        toUserId: "trader-b",
        fromName: "Kairu",
        toName: "TraderB",
      },
      "youGet",
      "youSend",
    ],
  ] as const)(
    "mails %s counter on a listing with the payment on the claimer's side",
    (_, offer, paid, unpaid) => {
      const [email] = plan(
        [row({ id: "countered", type: "offer_countered" })],
        {},
        { status: "pending", ...offer },
        saleCounter,
      );
      expect(email?.items[0]).toMatchObject({
        type: "offer_countered",
        party: "TraderB",
        [paid]: { payments: [{ amount: "9.00", currency: "USD" }] },
        [unpaid]: { payments: [] },
      });
    },
  );

  it.each([
    ["a first offer", { parentId: null, parentCounter: false }, false, false],
    [
      "a counter to an offer",
      { parentId: "parent", parentCounter: false },
      true,
      false,
    ],
    [
      "a counter to a counter",
      { parentId: "parent", parentCounter: true },
      true,
      true,
    ],
  ] as const)("says whether an answer is to %s", (_, offer, counter, again) => {
    const [email] = plan(
      [
        row({ id: "accepted", type: "offer_accepted" }),
        row({ id: "countered", type: "offer_countered" }),
      ],
      {},
      offer,
    );
    expect(email?.items).toMatchObject([
      { type: "offer_accepted", counter },
      { type: "offer_countered", again },
    ]);
  });

  // trader B, the trade's `from` side, asked @Kairu to cancel
  const cancelRequested = row({
    id: "cancel-requested",
    type: "trade_cancel_requested",
  });

  it.each(["accepted", "disputed"] as const)(
    "mails a request to cancel that still stands on a %s trade",
    (status) => {
      const [email] = plan(
        [cancelRequested],
        {},
        {
          status,
          cancelRequestedBy: "from",
        },
      );
      expect(email?.rowIds).toEqual(["cancel-requested"]);
    },
  );

  it.each([
    ["was withdrawn", { cancelRequestedBy: null }],
    ["was replaced by the recipient's own", { cancelRequestedBy: "to" }],
    [
      "outlived its cancelled trade",
      { status: "cancelled", cancelRequestedBy: "from" },
    ],
    [
      "outlived its completed trade",
      { status: "completed", cancelRequestedBy: "from" },
    ],
  ] as const)("drops a request to cancel that %s", (_, offer) => {
    expect(plan([cancelRequested], {}, offer)).toEqual([]);
  });

  // a moderator reminded @Kairu that the trade is waiting on them
  const reminder = row({
    id: "reminder",
    type: "trade_reminder",
    actorId: null,
  });

  it("names the trade's other party in a reminder to a verified address", () => {
    const [email] = plan([reminder]);
    expect(email?.items[0]).toMatchObject({
      type: "trade_reminder",
      party: "TraderB",
    });
  });

  it("mails a reminder to an unverified address without the trade", () => {
    const [email] = plan([reminder], { emailVerified: false });
    expect(email?.items).toEqual([
      {
        type: "trade_reminder_bare",
        id: "reminder",
        url: "https://apollo.test/trade/offer-1",
      },
    ]);
  });

  it.each([
    [
      "to an unverified address that can't take mail",
      { emailVerified: false, email: "kairu" },
      {},
    ],
    ["about a trade that has ended", {}, { status: "cancelled" }],
  ] as const)("drops a reminder %s", (_, recipient, offer) => {
    expect(plan([reminder], recipient, offer)).toEqual([]);
  });
});
