import { memoryAdapter } from "better-auth/adapters/memory";
import { betterAuth } from "better-auth/minimal";
import { describe, expect, test } from "bun:test";
import { activeMarketBan, marketBan, marketBanValues, tradingRefusal } from "../src/market-ban";

const now = new Date("2026-12-25T12:00:00Z");
const later = new Date("2026-12-25T12:00:01Z");
const clear = { banned: false, banExpires: null, marketBannedAt: null, marketBanExpires: null };

describe("activeMarketBan", () => {
  test.each([
    ["not banned", clear, null],
    ["banned with no expiry", { ...clear, marketBannedAt: now }, { until: null }],
    [
      "banned until later",
      { ...clear, marketBannedAt: now, marketBanExpires: later },
      { until: later },
    ],
    ["banned until now", { ...clear, marketBannedAt: now, marketBanExpires: now }, null],
  ])("%s", (_, user, expected) => {
    expect(activeMarketBan(user, now)).toEqual(expected);
  });
});

describe("tradingRefusal", () => {
  test.each([
    ["neither ban", clear, null],
    ["a market ban", { ...clear, marketBannedAt: now }, "market_banned"],
    ["a full ban", { ...clear, banned: true }, "forbidden"],
    ["both bans", { ...clear, banned: true, marketBannedAt: now }, "forbidden"],
  ] as const)("%s", (_, user, expected) => {
    expect(tradingRefusal(user, now)).toBe(expected);
  });
});

test("a ban's length is counted in seconds from now", () => {
  expect(marketBanValues({ reason: "scam", expiresIn: 1 }, now).marketBanExpires).toEqual(later);
});

/**
 * The fields' `input` and `returned` flags, checked through a real instance, since a flag dropped
 * from the schema would let a user lift their own ban or read why they were banned.
 */
describe("a market-banned user", () => {
  const baseURL = "http://localhost:3000";

  async function signUpBanned() {
    const auth = betterAuth({
      telemetry: { enabled: false },
      secret: crypto.randomUUID() + crypto.randomUUID(),
      baseURL,
      database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
      emailAndPassword: { enabled: true },
      plugins: [marketBan()],
    });
    const { headers, response } = await auth.api.signUpEmail({
      body: { email: "trader@example.org", password: "password", name: "trader" },
      returnHeaders: true,
    });
    const { internalAdapter } = await auth.$context;
    await internalAdapter.updateUser(
      response.user.id,
      marketBanValues({ reason: "scam", expiresIn: null }, now),
    );
    return {
      auth,
      cookie: headers.get("set-cookie")?.split(";")[0] ?? "",
      stored: () => internalAdapter.findUserById(response.user.id),
    };
  }

  test("reads their ban without its reason", async () => {
    const { auth, cookie, stored } = await signUpBanned();
    const session = await auth.api.getSession({ headers: new Headers({ cookie }) });

    expect(await stored()).toMatchObject({ marketBanReason: "scam" });
    expect(session?.user).toMatchObject({ marketBannedAt: now, marketBanExpires: null });
    expect(session?.user).not.toHaveProperty("marketBanReason");
  });

  test.each([{ marketBannedAt: null }, { marketBanExpires: "2020-01-01T00:00:00Z" }])(
    "can't lift it with %p",
    async (body) => {
      const { auth, cookie, stored } = await signUpBanned();
      await auth.handler(
        new Request(`${baseURL}/api/auth/update-user`, {
          method: "POST",
          headers: { cookie, origin: baseURL, "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      );

      expect(await stored()).toMatchObject({ marketBannedAt: now, marketBanExpires: null });
    },
  );
});
