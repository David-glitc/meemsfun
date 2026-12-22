import { describe, expect, test } from "bun:test";
import { arrangeWall, type ListedCoin } from "../src/lib/coins.ts";
import { loadPools } from "./external.ts";
import type { Fetch } from "./rpc.ts";
import { DRAFT_SECONDS } from "./store.ts";
import { harness, newWallet, unique } from "./testing.ts";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const TOKEN = "a-sign-in-token-long-enough";

function xWorld(accounts: readonly unknown[]) {
  const asked: { url: string; headers: Headers }[] = [];
  const fetcher: Fetch = async (input, init) => {
    const url = String(input);
    asked.push({ url, headers: new Headers(init?.headers) });
    if (url.startsWith("https://auth.privy.io/")) {
      const good = new Headers(init?.headers).get("authorization") === `Bearer ${TOKEN}`;
      return good
        ? Response.json({ user: { linked_accounts: accounts } })
        : new Response("no", { status: 401 });
    }
    if (url.startsWith("https://api.fxtwitter.com/")) {
      return Response.json({ user: { description: "  frog enjoyer ", avatar_url: null } });
    }
    return new Response(JPEG, { headers: { "content-type": "image/jpeg" } });
  };
  return { asked, h: harness({ PRIVY_APP_ID: "app" }, fetcher) };
}

const X = {
  type: "twitter_oauth",
  username: "frogman",
  name: "Frog Man",
  profile_picture_url: "https://pbs.twimg.com/profile_images/1/a_normal.jpg",
};
const solana = (address: string) => ({ type: "wallet", chain_type: "solana", address });

describe("proving an X account", () => {
  test("a real sign-in verifies its wallets and brings name, bio and picture", async () => {
    const wallet = unique(32);
    const { h, asked } = xWorld([
      X,
      solana(wallet),
      { ...solana("0xabc"), chain_type: "ethereum" },
    ]);
    const { status, body } = await h.post("/api/x", { token: TOKEN });
    expect(status).toBe(200);
    expect(body["x"]).toMatchObject({ handle: "frogman", name: "Frog Man", bio: "frog enjoyer" });
    expect(JSON.stringify(body["x"])).toContain("/api/media/");
    expect(asked.some((a) => a.url.endsWith("a_400x400.jpg"))).toBe(true);
    const profile = (await h.send(`/api/profiles/${wallet}`)).body["profile"];
    expect(profile).toMatchObject({ xHandle: "frogman", handle: null });
  });

  test("a bad token, no X account or no wallet proves nothing", async () => {
    const wallet = unique(32);
    const { h } = xWorld([X, solana(wallet)]);
    expect((await h.post("/api/x", { token: "somebody-elses-old-token" })).status).toBe(401);
    expect((await xWorld([solana(wallet)]).h.post("/api/x", { token: TOKEN })).status).toBe(409);
    expect((await xWorld([X]).h.post("/api/x", { token: TOKEN })).status).toBe(409);
    expect((await harness().post("/api/x", { token: TOKEN })).status).toBe(503);
    expect(h.store.profile(wallet, h.clock.now).xHandle).toBeNull();
  });

  test("an X account moves with its owner instead of verifying two people", async () => {
    const [first, second] = [unique(32), unique(32)];
    const { h } = xWorld([X, solana(second)]);
    h.store.proveX([first], "FrogMan", h.clock.now);
    await h.post("/api/x", { token: TOKEN });
    expect(h.store.profile(first, h.clock.now).xHandle).toBeNull();
    expect(h.store.profile(second, h.clock.now).xHandle).toBe("frogman");
  });

  test("nobody can type their way to a verified X account, and our own pictures save", async () => {
    const h = harness();
    const wallet = await newWallet();
    const payload = {
      handle: "frog",
      name: "Frog",
      xHandle: "jack",
      avatarUrl: "/assets/avatars/frog.svg",
    };
    const saved = await h.post("/api/profiles", await wallet.sign("profile", payload, h.clock.now));
    expect(saved.status).toBe(200);
    expect(saved.body["profile"]).toMatchObject({
      name: "Frog",
      xHandle: null,
      avatarUrl: "/assets/avatars/frog.svg",
    });
  });
});

const pool = (symbol: string, change: Record<string, unknown> = {}) => ({
  address: unique(32),
  launchpad: "met-dbc",
  token_x: {
    address: unique(32),
    name: symbol,
    symbol,
    price: 0.0000001,
    market_cap: 5,
    holders: 9,
  },
  created_at: 1_797_452_677_000,
  tvl: 20_000,
  volume: { "1h": 10, "24h": 100 },
  ...change,
});

describe("the wall", () => {
  test("keeps tradable Meteora launches and drops the rest", async () => {
    const rows = [
      pool("FROG"),
      pool("EMPTY", { tvl: 0 }),
      pool("PLAIN", { launchpad: "" }),
      pool("USDC"),
      { nonsense: true },
    ];
    const coins = await loadPools(async () => Response.json({ data: rows }));
    expect(coins.map((c) => c.symbol)).toEqual(["FROG"]);
    expect(coins[0]).toMatchObject({
      venue: "METEORA",
      priceUsd: "0.0000001",
      createdAt: 1_797_452_677,
      stats: { holders: 9, liquidityUsd: 20_000, volume1hUsd: 10 },
    });
    await expect(loadPools(async () => new Response("", { status: 500 }))).rejects.toThrow();
  });

  test("filters and sorts by token figures, with unknown ones last", () => {
    const coin = (symbol: string, cap: number | null, change: number | null, hours: number) =>
      ({
        symbol,
        venue: "METEORA",
        marketCapUsd: cap,
        change24hPct: change,
        volume24hUsd: null,
        liquidityUsd: 20_000,
        createdAt: 1_000_000 - hours * 3_600,
        stats: null,
      }) as ListedCoin;
    const coins = [coin("A", 50_000, null, 2), coin("B", 2e6, 5, 30), coin("C", 90_000, 80, 400)];
    const none = { cap: "", age: "", liq: "" };
    const order = (...args: [Parameters<typeof arrangeWall>[1], Partial<typeof none>?]) =>
      arrangeWall(coins, args[0], { ...none, ...args[1] }, 1_000_000)
        .map((c) => c.symbol)
        .join("");
    expect(order("GAINERS")).toBe("CBA");
    expect(order("NEW")).toBe("ABC");
    expect(order("SIZE")).toBe("BCA");
    expect(order("SIZE", { cap: "100k" })).toBe("CA");
    expect(order("NEW", { age: "1d" })).toBe("A");
    expect(order("NEW", { liq: "50k" })).toBe("");
    expect(order("NEW", { cap: "rubbish" })).toBe("ABC");
  });
});

describe("agents", () => {
  const prepare = async (h: ReturnType<typeof harness>, args: Record<string, unknown>) => {
    const reply = await h.post("/api/mcp", {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "prepare_launch", arguments: args },
    });
    return JSON.stringify(reply.body);
  };
  const good = { agent: "Claude", name: "Frog", symbol: "frog", tier: "FLASH", text: "ribbit" };

  test("an agent's launch waits for a signature and carries its name into the metadata", async () => {
    const h = harness();
    const id = /draft=([0-9a-f-]{36})/.exec(await prepare(h, good))?.[1] ?? "";
    const draft = await h.send(`/api/drafts/${id}`);
    expect(draft.body["draft"]).toMatchObject({
      agent: "Claude",
      symbol: "FROG",
      runTier: "FLASH",
    });
    const meem = { kind: "POST", text: "ribbit" };
    const terms = { name: "Frog", symbol: "FROG", meem, runTier: "FLASH" };
    const read = async (body: Record<string, unknown>) => {
      const made = await h.post("/api/metadata", body);
      return JSON.stringify((await h.send(new URL(String(made.body["uri"])).pathname)).body);
    };
    expect(await read({ ...terms, draft: id })).toContain('"agent":"Claude"');
    // Nobody can give themselves the label, or borrow it with a made-up draft.
    expect(await read({ ...terms, agent: "Claude", draft: "made-up" })).not.toContain("agent");
    h.clock.now += 8 * 86_400;
    expect((await h.send(`/api/drafts/${id}`)).status).toBe(404);
  });

  test("refuses a launch with nothing in it or a name that isn't one", async () => {
    const h = harness();
    expect(await prepare(h, { ...good, text: "" })).not.toContain("draft=");
    expect(await prepare(h, { ...good, agent: "<b>x</b>" })).not.toContain("draft=");
    expect(await prepare(h, { ...good, tier: "FOREVER" })).not.toContain("draft=");
  });

  test("the waitlist count is the number of wallets that joined", async () => {
    const h = harness();
    expect((await h.send("/api/whitelist")).body["count"]).toBe(0);
    h.store.joinWhitelist(unique(32), h.clock.now);
    h.store.joinWhitelist(unique(32), h.clock.now);
    expect((await h.send("/api/whitelist")).body["count"]).toBe(2);
  });
});

describe("agent keys", () => {
  const mcp = (h: ReturnType<typeof harness>, name: string, key?: string, args = {}) =>
    h.send("/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(key ? { authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });

  test("a key is made by its wallet, works over MCP, and stops the moment it is revoked", async () => {
    const h = harness();
    const wallet = await newWallet();
    const keys = async (payload: Record<string, unknown>) =>
      h.post("/api/agent-keys", await wallet.sign("agent-key", payload, h.clock.now));
    const made = await keys({ do: "create", label: "Claude", days: 30 });
    expect(made.status).toBe(201);
    const key = String(made.body["key"]);
    expect(key).toMatch(/^meems_/);
    // Only a digest is stored.
    expect(JSON.stringify(h.db.all("SELECT * FROM agent_keys"))).not.toContain(key);

    const me = await mcp(h, "whoami", key);
    expect(JSON.stringify(me.body)).toContain(wallet.address);
    expect(JSON.stringify((await mcp(h, "whoami")).body)).toContain("No agent key");
    expect((await mcp(h, "whoami", "meems_1111111111111111111111111111111111")).status).toBe(401);
    expect((await mcp(h, "whoami", "sk-not-ours")).status).toBe(401);

    const [listed] = (await keys({ do: "list" })).body["keys"] as { id: string }[];
    expect(listed).toMatchObject({ label: "Claude" });
    await keys({ do: "revoke", id: listed?.id });
    expect((await mcp(h, "whoami", key)).status).toBe(401);
    expect((await keys({ do: "create", label: "x", days: 3650 })).status).toBe(400);
  });

  test("a launch prepared with a key only wears the agent's name for that key's wallet", async () => {
    const h = harness();
    const wallet = await newWallet();
    const made = await h.post(
      "/api/agent-keys",
      await wallet.sign("agent-key", { do: "create", label: "Claude", days: 7 }, h.clock.now),
    );
    const reply = await mcp(h, "prepare_launch", String(made.body["key"]), {
      name: "Frog",
      symbol: "FROG",
      tier: "HOUR",
      text: "ribbit",
    });
    const id = /draft=([0-9a-f-]{36})/.exec(JSON.stringify(reply.body))?.[1] ?? "";
    const draft = await h.send(`/api/drafts/${id}`);
    expect(draft.body["draft"]).toMatchObject({ agent: "Claude", for: wallet.address });
    const meta = await h.post("/api/metadata", {
      name: "Frog",
      symbol: "FROG",
      meem: { kind: "POST", text: "ribbit" },
      runTier: "HOUR",
      draft: id,
    });
    const body = JSON.stringify((await h.send(new URL(String(meta.body["uri"])).pathname)).body);
    expect(body).toContain(`"agentFor":"${wallet.address}"`);
  });

  test("a wallet only lists its own unexpired drafts, with safe summary fields", async () => {
    const h = harness();
    const [alice, bob] = await Promise.all([newWallet(), newWallet()]);
    const makeKey = async (wallet: typeof alice, label: string): Promise<string> =>
      String(
        (
          await h.post(
            "/api/agent-keys",
            await wallet.sign("agent-key", { do: "create", label, days: 7 }, h.clock.now),
          )
        ).body["key"],
      );
    const [aliceKey, bobKey] = await Promise.all([
      makeKey(alice, "Alice Agent"),
      makeKey(bob, "Bob Agent"),
    ]);
    const prepareWith = async (key: string | undefined, args: Record<string, unknown>) => {
      const reply = await mcp(h, "prepare_launch", key, args);
      return /draft=([0-9a-f-]{36})/.exec(JSON.stringify(reply.body))?.[1] ?? "";
    };
    const guestId = await prepareWith(undefined, {
      agent: "Guest",
      name: "Guest Coin",
      symbol: "GUEST",
      tier: "FLASH",
      text: "not owned",
    });
    const aliceId = await prepareWith(aliceKey, {
      name: "Alice Coin",
      symbol: "ALICE",
      tier: "HOUR",
      text: "  first preview  ",
    });
    h.clock.now += 1;
    const bobId = await prepareWith(bobKey, {
      name: "Bob Coin",
      symbol: "BOB",
      tier: "DAILY",
      text: "bob preview",
    });
    expect([guestId, aliceId, bobId].every((id) => id.length > 0)).toBe(true);

    const aliceReply = await h.post("/api/drafts", await alice.sign("drafts", {}, h.clock.now));
    expect(aliceReply.status).toBe(200);
    expect(aliceReply.body["drafts"]).toEqual([
      {
        id: aliceId,
        agent: "Alice Agent",
        name: "Alice Coin",
        symbol: "ALICE",
        runTier: "HOUR",
        createdAt: h.clock.now - 1,
        expiresAt: h.clock.now - 1 + DRAFT_SECONDS,
        preview: "first preview",
      },
    ]);

    const bobReply = await h.post("/api/drafts", await bob.sign("drafts", {}, h.clock.now));
    expect(bobReply.status).toBe(200);
    expect(bobReply.body["drafts"]).toMatchObject([{ id: bobId, agent: "Bob Agent" }]);
    expect(JSON.stringify(bobReply.body)).not.toContain(guestId);
    expect(JSON.stringify(bobReply.body)).not.toContain(aliceId);
    expect((await h.post("/api/drafts", {})).status).toBe(400);

    // A new draft clears owner links whose drafts have expired.
    h.clock.now += DRAFT_SECONDS + 1;
    expect(
      (await h.post("/api/drafts", await alice.sign("drafts", {}, h.clock.now))).body["drafts"],
    ).toEqual([]);
    await prepareWith(undefined, {
      agent: "Guest",
      name: "Another",
      symbol: "AGAIN",
      tier: "FLASH",
      text: "clears old links",
    });
    expect(h.db.all("SELECT * FROM draft_owners")).toEqual([]);
  });
});
