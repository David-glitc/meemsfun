import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { Db, Row } from "./db.ts";
import { isRecord, parseJson } from "./http.ts";
import { encrypt, fromBase64Url, hkdf, migratePush, readEndpoint, toBase64Url } from "./push.ts";
import { harness, newWallet, unique } from "./testing.ts";

const utf8 = (value: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(value);
const MINT = unique(32);
const CREATOR = unique(32);

/** A browser: it makes keys, and reads what its push service is handed. */
async function browser(name: string) {
  const ecdh = { name: "ECDH", namedCurve: "P-256" };
  const pair = await crypto.subtle.generateKey(ecdh, true, ["deriveBits"]);
  if (!("privateKey" in pair)) {
    throw new Error("No key pair");
  }
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const keys = { p256dh: toBase64Url(raw), auth: toBase64Url(auth) };
  const read = async (sealed: Uint8Array<ArrayBuffer>): Promise<string> => {
    const salt = sealed.slice(0, 16);
    const theirs = sealed.slice(21, 86);
    const peer = await crypto.subtle.importKey("raw", theirs, ecdh, false, []);
    const shared = new Uint8Array(
      await crypto.subtle.deriveBits({ name: "ECDH", public: peer }, pair.privateKey, 256),
    );
    const info = new Uint8Array([...utf8("WebPush: info\0"), ...raw, ...theirs]);
    const seed = await hkdf(shared, auth, info, 32);
    const key = await crypto.subtle.importKey(
      "raw",
      await hkdf(seed, salt, utf8("Content-Encoding: aes128gcm\0"), 16),
      "AES-GCM",
      false,
      ["decrypt"],
    );
    const iv = await hkdf(seed, salt, utf8("Content-Encoding: nonce\0"), 12);
    const plain = new Uint8Array(
      await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, sealed.slice(86)),
    );
    expect(plain.at(-1)).toBe(2);
    return new TextDecoder().decode(plain.slice(0, -1));
  };
  const endpoint = `https://fcm.googleapis.com/fcm/send/${name}`;
  return { endpoint, read, subscription: { endpoint, keys } };
}

type Browser = Awaited<ReturnType<typeof browser>>;

/** The API with a push service that keeps what it is sent. */
function setup(status = 201) {
  const posts: { readonly url: string; readonly init: RequestInit }[] = [];
  const h = harness({}, async (url, init = {}) => {
    posts.push({ url, init });
    return new Response(null, { status });
  });
  const inbox = async (who: Browser): Promise<string[]> => {
    const mine = posts.filter((p) => p.url === who.endpoint);
    const titles: string[] = [];
    for (const { init } of mine) {
      if (!(init.body instanceof Uint8Array)) {
        throw new Error("Not bytes");
      }
      const notice = parseJson(await who.read(new Uint8Array(init.body)));
      titles.push(isRecord(notice) ? `${notice["title"]}. ${notice["body"]}` : "");
    }
    return titles;
  };
  const save = (who: Browser, more: object) =>
    h.post("/api/push", { subscription: who.subscription, ...more });
  const coin = (seconds: number): void => {
    h.db.all(
      `INSERT INTO coins (mint, venue, name, symbol, meem, creator, created_at, pool, launch_signature)
        VALUES (?, 'MEEMS', 'Frog', 'FROG', '{}', ?, ?, ?, ?)`,
      MINT,
      CREATOR,
      h.clock.now,
      unique(32),
      unique(64),
    );
    h.db.all(
      "INSERT INTO runs VALUES (?, 1, ?, ?, '1000000000', NULL, NULL)",
      MINT,
      h.clock.now,
      h.clock.now + seconds,
    );
  };
  return { ...h, posts, inbox, save, coin };
}

test("a message can be read by the browser it was made for and by nobody else", async () => {
  const [mine, other] = [await browser("a"), await browser("b")];
  const { p256dh, auth } = mine.subscription.keys;
  const sealed = await encrypt("gm", p256dh, auth);
  expect(await mine.read(sealed)).toBe("gm");
  expect(other.read(sealed)).rejects.toThrow();
});

test("only real push services can be reached", () => {
  expect(readEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x")).toContain("wpush");
  expect(readEndpoint("https://web.push.apple.com/x")).toContain("apple");
  for (const bad of [
    "http://fcm.googleapis.com/x",
    "https://fcm.googleapis.com.evil.test/x",
    "https://evilpush.apple.com.test/x",
    "https://fcm.googleapis.com:8080/x",
    "https://127.0.0.1/x",
    "nonsense",
    null,
  ]) {
    expect(() => readEndpoint(bad)).toThrow();
  }
});

test("turning alerts on sends one signed hello", async () => {
  const s = setup();
  const who = await browser("hello");
  expect((await s.save(who, { alerts: {}, hello: true })).status).toBe(200);
  await s.api.settleDueRuns();
  await s.api.settleDueRuns();
  expect(await s.inbox(who)).toEqual(["Alerts are on. We'll only tap you for what you picked."]);

  const { key } = (await s.send("/api/push/key")).body;
  const sent = new Headers(s.posts[0]?.init.headers).get("authorization") ?? "";
  const [, token = "", k] = /^vapid t=(.+), k=(.+)$/.exec(sent) ?? [];
  expect(k).toBe(String(key));
  const [head = "", claims = "", signature = ""] = token.split(".");
  const ecdsa = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" };
  const raw = fromBase64Url(String(key));
  const verifier = await crypto.subtle.importKey("raw", raw, ecdsa, false, ["verify"]);
  expect(
    await crypto.subtle.verify(
      ecdsa,
      verifier,
      fromBase64Url(signature),
      utf8(`${head}.${claims}`),
    ),
  ).toBe(true);
  expect(atob(claims)).toContain("https://fcm.googleapis.com");
});

test("the five-minute warning reaches watchers and holders who want it, once", async () => {
  const s = setup();
  s.coin(900);
  const [watcher, holder, quiet, stranger] = [
    await browser("watcher"),
    await browser("holder"),
    await browser("quiet"),
    await browser("stranger"),
  ];
  const wallet = unique(32);
  s.db.all(
    "INSERT INTO positions VALUES (?, ?, '5', '1', '0', 1, '0', 0, NULL, 0, 0, 0)",
    MINT,
    wallet,
  );
  await s.save(watcher, { alerts: { endings: true }, mints: [MINT] });
  await s.save(holder, { alerts: { endings: true }, wallet });
  await s.save(quiet, { alerts: { endings: false }, mints: [MINT] });
  await s.save(stranger, { alerts: { endings: true } });
  expect(s.wakes.at(-1)).toBe(s.clock.now + 600);
  await s.api.settleDueRuns();
  expect(s.posts).toHaveLength(0);
  s.clock.now += 600;
  await s.api.settleDueRuns();
  await s.api.settleDueRuns();
  const warning = "$FROG is nearly out of time. Trading closes in 5 minutes. Hold or go.";
  expect(await s.inbox(watcher)).toEqual([warning]);
  expect(await s.inbox(holder)).toEqual([warning]);
  expect(s.posts).toHaveLength(2);
});

test("survivors hear their share, creators hear buys, followers hear launches", async () => {
  const s = setup();
  s.coin(900);
  const { push } = s;
  const [king, maker, fan] = [await browser("king"), await browser("maker"), await browser("fan")];
  const [kingWallet, fanWallet] = [unique(32), unique(32)];
  const everything = { endings: true, results: true, mine: true, follows: true };
  await s.save(king, { alerts: everything, wallet: kingWallet });
  await s.save(maker, { alerts: everything, wallet: CREATOR });
  await s.save(fan, { alerts: everything, wallet: fanWallet });
  s.db.all("INSERT INTO follows VALUES (?, ?)", fanWallet, CREATOR);
  s.db.all("INSERT INTO results VALUES (?, 1, ?, '1', 900, 1, 1, '310000000')", MINT, kingWallet);
  push.launched(MINT, CREATOR, s.clock.now);
  push.bought(MINT, CREATOR, kingWallet, s.clock.now);
  push.bought(MINT, CREATOR, kingWallet, s.clock.now);
  push.bought(MINT, CREATOR, CREATOR, s.clock.now);
  push.runSettled(MINT, 1, s.clock.now);
  push.runSettled(MINT, 1, s.clock.now);
  await push.drain(s.clock.now);
  expect(await s.inbox(king)).toEqual([
    "You're the King of $FROG. Your share of the pot is 0.31 SOL.",
  ]);
  expect(await s.inbox(maker)).toEqual(["Someone bought $FROG. Your meemcoin is moving."]);
  expect(await s.inbox(fan)).toEqual([
    "Someone you follow launched $FROG. The clock is already running.",
  ]);
});

test("a browser that is gone is forgotten, and a busy service is retried three times", async () => {
  const gone = setup(410);
  await gone.save(await browser("gone"), { alerts: {}, hello: true });
  await gone.api.settleDueRuns();
  expect(gone.db.all("SELECT * FROM push_subs")).toHaveLength(0);

  const busy = setup(503);
  await busy.save(await browser("busy"), { alerts: {}, hello: true });
  for (let i = 0; i < 6; i++) {
    await busy.api.settleDueRuns();
  }
  expect(busy.posts).toHaveLength(3);
  expect(busy.db.all("SELECT * FROM push_queue")).toHaveLength(0);
});

test("one alarm never sends more than the free plan allows, and turning off clears everything", async () => {
  const s = setup();
  for (let i = 0; i < 25; i++) {
    await s.save(await browser(`crowd-${i}`), { alerts: {}, hello: true });
  }
  await s.push.drain(s.clock.now);
  expect(s.posts).toHaveLength(20);
  expect(s.push.nextWake(s.clock.now)).toBe(s.clock.now + 1);
  await s.push.drain(s.clock.now);
  expect(s.posts).toHaveLength(25);
  const who = await browser("off");
  await s.save(who, { alerts: {}, mints: [MINT], hello: true });
  await s.post("/api/push/off", { endpoint: who.endpoint });
  expect(s.db.all("SELECT * FROM push_queue")).toHaveLength(0);
  expect(s.db.all("SELECT * FROM push_watches")).toHaveLength(0);
});

test("older push subscriptions gain draft alerts once, enabled by default", () => {
  const sqlite = new Database(":memory:");
  const db: Db = {
    all: (query, ...params) =>
      sqlite
        .query<Row, (string | number | null | Uint8Array)[]>(query)
        .all(...params.map((p) => (p instanceof ArrayBuffer ? new Uint8Array(p) : p))),
    transaction: (work) => sqlite.transaction(work)(),
  };
  db.all(
    `CREATE TABLE push_subs (
      endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, wallet TEXT,
      endings INTEGER NOT NULL, results INTEGER NOT NULL, mine INTEGER NOT NULL, follows INTEGER NOT NULL)`,
  );
  db.all(
    "INSERT INTO push_subs VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    "https://fcm.googleapis.com/fcm/send/old",
    "p256dh",
    "auth",
    "wallet",
    1,
    0,
    1,
    0,
  );
  migratePush(db);
  migratePush(db);
  const columns = db.all("PRAGMA table_info(push_subs)").map((column) => String(column["name"]));
  expect(columns).toContain("drafts");
  expect(db.all("SELECT drafts FROM push_subs")).toEqual([{ drafts: 1 }]);
});

test("a draft notice reaches only its owner's browsers that want drafts, once", async () => {
  const s = setup();
  const [owner, quiet, other] = [
    await browser("draft-owner"),
    await browser("draft-quiet"),
    await browser("draft-other"),
  ];
  const [ownerWallet, otherWallet] = [unique(32), unique(32)];
  const everything = { endings: true, results: true, mine: true, follows: true, drafts: true };
  await s.save(owner, { alerts: everything, wallet: ownerWallet });
  await s.save(quiet, { alerts: { ...everything, drafts: false }, wallet: ownerWallet });
  await s.save(other, { alerts: everything, wallet: otherWallet });

  const id = crypto.randomUUID();
  const draft = { id, wallet: ownerWallet, agent: "Claude", symbol: "FROG" };
  s.push.draftReady(draft, s.clock.now);
  s.push.draftReady(draft, s.clock.now);
  const queued = s.db.all("SELECT endpoint, body FROM push_queue");
  expect(queued).toHaveLength(1);
  expect(queued[0]?.["endpoint"]).toBe(owner.endpoint);
  expect(JSON.parse(String(queued[0]?.["body"]))).toMatchObject({
    title: "Claude prepared $FROG",
    path: `/launch?draft=${id}`,
    tag: `draft:${id}`,
  });
  await s.push.drain(s.clock.now);
  expect(await s.inbox(owner)).toEqual([
    "Claude prepared $FROG. Review the draft and sign the launch.",
  ]);
  expect(await s.inbox(quiet)).toEqual([]);
  expect(await s.inbox(other)).toEqual([]);
});

test("prepare_launch notifies the owner for an agent key and stays quiet for guests", async () => {
  const s = setup();
  const wallet = await newWallet();
  const owner = await browser("agent-owner");
  const everything = { endings: true, results: true, mine: true, follows: true, drafts: true };
  await s.save(owner, { alerts: everything, wallet: wallet.address });
  const made = await s.post(
    "/api/agent-keys",
    await wallet.sign("agent-key", { do: "create", label: "Claude", days: 7 }, s.clock.now),
  );
  const key = String(made.body["key"]);
  const prepare = (authorization?: string) =>
    s.send("/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(authorization ? { authorization: `Bearer ${authorization}` } : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "prepare_launch",
          arguments: {
            agent: "Claude",
            name: "Frog",
            symbol: "FROG",
            tier: "FLASH",
            text: "ribbit",
          },
        },
      }),
    });

  const reply = await prepare(key);
  expect(reply.status).toBe(200);
  expect(JSON.stringify(reply.body)).toContain("draft=");
  await s.api.settleDueRuns();
  const notice = "Claude prepared $FROG. Review the draft and sign the launch.";
  expect(await s.inbox(owner)).toEqual([notice]);

  await prepare();
  await s.api.settleDueRuns();
  expect(await s.inbox(owner)).toEqual([notice]);
});
