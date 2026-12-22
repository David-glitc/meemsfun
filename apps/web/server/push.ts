/**
 * Web push. A browser hands us an endpoint at its own push service and two keys; we encrypt each
 * message for it (RFC 8291) and sign the request with a key pair this object makes for itself.
 * Everything we tell people is already public on Solana, so a wallet here is a filter, not a claim.
 */
import { type Db, num, type Row, str, strOrNull } from "./db.ts";
import { HttpError, isAddress, isRecord, type Json } from "./http.ts";
import type { Fetch } from "./rpc.ts";

export const PUSH_SCHEMA: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS push_keys (
    id INTEGER PRIMARY KEY CHECK (id = 1), public TEXT NOT NULL, private TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS push_subs (
    endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, wallet TEXT,
    endings INTEGER NOT NULL, results INTEGER NOT NULL, mine INTEGER NOT NULL, follows INTEGER NOT NULL,
    drafts INTEGER NOT NULL DEFAULT 1)`,
  "CREATE INDEX IF NOT EXISTS push_subs_wallet ON push_subs (wallet)",
  `CREATE TABLE IF NOT EXISTS push_watches (
    endpoint TEXT NOT NULL, mint TEXT NOT NULL, PRIMARY KEY (endpoint, mint))`,
  "CREATE INDEX IF NOT EXISTS push_watches_mint ON push_watches (mint)",
  "CREATE TABLE IF NOT EXISTS push_sent (key TEXT PRIMARY KEY, at INTEGER NOT NULL)",
  `CREATE TABLE IF NOT EXISTS push_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT, endpoint TEXT NOT NULL, body TEXT NOT NULL,
    expires_at INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0)`,
];

/** Adds columns introduced after a database first made its push tables. Safe to run on every start. */
export function migratePush(db: Db): void {
  const columns = db.all("PRAGMA table_info(push_subs)");
  if (!columns.some((column) => column["name"] === "drafts")) {
    db.all("ALTER TABLE push_subs ADD COLUMN drafts INTEGER NOT NULL DEFAULT 1");
  }
}

export const ALERT_KINDS = ["endings", "results", "mine", "follows", "drafts"] as const;
export type Notice = {
  readonly title: string;
  readonly body: string;
  readonly path: string;
  readonly tag: string;
};

/** People hear about the end this long before it. */
const LEAD_SECONDS = 300;
/** Buys of your own coin are reported at most this often for each coin. */
const MINE_EVERY_SECONDS = 900;
/** The free plan allows 50 outgoing requests an invocation, and settling a run needs some of them. */
const BATCH = 20;
const MAX_TRIES = 3;
const MAX_WATCHES = 50;
const SITE = "https://meems.fun";
/** We only ever post to real push services, so this can't be used to reach anything else. */
const PUSH_HOSTS =
  /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;

const utf8 = (value: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(value);

export function toBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const raw = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

function join(...parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((size, part) => size + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

export async function hkdf(
  secret: Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  length: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  const params = { name: "HKDF", hash: "SHA-256", salt, info };
  return new Uint8Array(await crypto.subtle.deriveBits(params, key, length * 8));
}

const ECDH = { name: "ECDH", namedCurve: "P-256" } as const;
const ECDSA = { name: "ECDSA", namedCurve: "P-256" } as const;

async function makeKeys(algorithm: typeof ECDH | typeof ECDSA, usage: "deriveBits" | "sign") {
  const pair = await crypto.subtle.generateKey(algorithm, true, [
    usage,
    ...(usage === "sign" ? (["verify"] as const) : []),
  ]);
  if (!("privateKey" in pair)) {
    throw new Error("No key pair");
  }
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { pair, raw };
}

/** RFC 8291 with one record, which is all a short notice needs. */
export async function encrypt(
  message: string,
  p256dh: string,
  auth: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const theirs = fromBase64Url(p256dh);
  const { pair, raw: ours } = await makeKeys(ECDH, "deriveBits");
  const peer = await crypto.subtle.importKey("raw", theirs, ECDH, false, []);
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: peer }, pair.privateKey, 256),
  );
  const seed = await hkdf(
    shared,
    fromBase64Url(auth),
    join(utf8("WebPush: info\0"), theirs, ours),
    32,
  );
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw",
    await hkdf(seed, salt, utf8("Content-Encoding: aes128gcm\0"), 16),
    "AES-GCM",
    false,
    ["encrypt"],
  );
  const iv = await hkdf(seed, salt, utf8("Content-Encoding: nonce\0"), 12);
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    join(utf8(message), new Uint8Array([2])),
  );
  // Salt, record size (4096), the length of our public key, then the key itself.
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, new Uint8Array(sealed));
}

function keyOf(value: unknown, bytes: number, name: string): string {
  if (typeof value === "string" && /^[\w-]{16,120}$/.test(value)) {
    if (fromBase64Url(value).length === bytes) {
      return value;
    }
  }
  throw new HttpError(400, `${name} is not a push key`);
}

export function readEndpoint(value: unknown): string {
  const url =
    typeof value === "string" && value.length <= 1_024 && URL.canParse(value)
      ? new URL(value)
      : null;
  if (url?.protocol !== "https:" || url.port !== "" || !PUSH_HOSTS.test(url.hostname)) {
    throw new HttpError(400, "That is not a browser's push address");
  }
  return url.href;
}

export class Push {
  private readonly db: Db;
  private readonly fetcher: Fetch;

  constructor(db: Db, fetcher: Fetch) {
    this.db = db;
    this.fetcher = fetcher;
  }

  // The browsers we tell

  private async keys(): Promise<{ readonly publicKey: string; readonly privateKey: string }> {
    const read = (): Row | undefined => this.db.all("SELECT * FROM push_keys WHERE id = 1")[0];
    if (!read()) {
      const { pair, raw } = await makeKeys(ECDSA, "sign");
      const jwk = JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey));
      // Two first requests can race. The first row wins and both then read it.
      this.db.all("INSERT OR IGNORE INTO push_keys VALUES (1, ?, ?)", toBase64Url(raw), jwk);
    }
    const row = read();
    if (!row) {
      throw new Error("No push keys");
    }
    return { publicKey: str(row, "public"), privateKey: str(row, "private") };
  }

  async publicKey(): Promise<string> {
    return (await this.keys()).publicKey;
  }

  /** Saves everything about one browser at once. The browser is the only copy of its choices. */
  save(body: Json, now: number): void {
    const sub = isRecord(body["subscription"]) ? body["subscription"] : {};
    const secrets = isRecord(sub["keys"]) ? sub["keys"] : {};
    const endpoint = readEndpoint(sub["endpoint"]);
    const p256dh = keyOf(secrets["p256dh"], 65, "p256dh");
    const auth = keyOf(secrets["auth"], 16, "auth");
    const wallet = isAddress(body["wallet"]) ? body["wallet"] : null;
    const chosen = isRecord(body["alerts"]) ? body["alerts"] : {};
    const mints = Array.isArray(body["mints"]) ? body["mints"].filter(isAddress) : [];
    this.db.transaction(() => {
      this.db.all(
        "INSERT OR REPLACE INTO push_subs VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        endpoint,
        p256dh,
        auth,
        wallet,
        ...ALERT_KINDS.map((kind) => (chosen[kind] === true ? 1 : 0)),
      );
      this.db.all("DELETE FROM push_watches WHERE endpoint = ?", endpoint);
      for (const mint of new Set(mints.slice(0, MAX_WATCHES))) {
        this.db.all("INSERT INTO push_watches VALUES (?, ?)", endpoint, mint);
      }
      if (body["hello"] === true) {
        this.queue([endpoint], now + 120, {
          title: "Alerts are on",
          body: "We'll only tap you for what you picked.",
          path: "/settings",
          tag: "hello",
        });
      }
    });
  }

  remove(endpoint: string): void {
    for (const table of ["push_subs", "push_watches", "push_queue"]) {
      this.db.all(`DELETE FROM ${table} WHERE endpoint = ?`, endpoint);
    }
  }

  // What we tell them

  private queue(endpoints: readonly string[], expiresAt: number, notice: Notice): void {
    for (const endpoint of endpoints) {
      this.db.all(
        "INSERT INTO push_queue (endpoint, body, expires_at) VALUES (?, ?, ?)",
        endpoint,
        JSON.stringify(notice),
        expiresAt,
      );
    }
  }

  /** True the first time it sees a key, so nothing is ever announced twice. */
  private once(key: string, now: number): boolean {
    if (this.db.all("SELECT key FROM push_sent WHERE key = ?", key).length > 0) {
      return false;
    }
    this.db.all("INSERT INTO push_sent VALUES (?, ?)", key, now);
    return true;
  }

  private symbol(mint: string): string {
    const row = this.db.all("SELECT symbol FROM coins WHERE mint = ? AND hidden = 0", mint)[0];
    return row ? str(row, "symbol") : "";
  }

  /** Five minutes out: everyone who asked about the coin, and everyone who holds it. */
  endingSoon(now: number): void {
    for (const row of this.unannounced(now + LEAD_SECONDS)) {
      const [mint, endsAt] = [str(row, "mint"), num(row, "ends_at")];
      const symbol = this.symbol(mint);
      if (!this.once(`ending:${mint}:${num(row, "number")}`, now) || !symbol || endsAt <= now) {
        continue;
      }
      const people = this.db.all(
        `SELECT s.endpoint FROM push_subs s WHERE s.endings = 1 AND (
          EXISTS (SELECT 1 FROM push_watches w WHERE w.endpoint = s.endpoint AND w.mint = ?)
          OR EXISTS (SELECT 1 FROM positions p
            WHERE p.wallet = s.wallet AND p.mint = ? AND p.tokens <> '0'))`,
        mint,
        mint,
      );
      const minutes = Math.max(1, Math.round((endsAt - now) / 60));
      this.queue(
        people.map((p) => str(p, "endpoint")),
        endsAt,
        {
          title: `$${symbol} is nearly out of time`,
          body: `Trading closes in ${minutes} ${minutes === 1 ? "minute" : "minutes"}. Hold or go.`,
          path: `/coin?mint=${mint}`,
          tag: mint,
        },
      );
    }
  }

  private unannounced(before: number): Row[] {
    return this.db.all(
      `SELECT mint, number, ends_at FROM runs r WHERE finalised_at IS NULL AND ends_at <= ?
        AND NOT EXISTS (SELECT 1 FROM push_sent p WHERE p.key = 'ending:' || r.mint || ':' || r.number)
        ORDER BY ends_at LIMIT 20`,
      before,
    );
  }

  /** A run was settled: each survivor hears their own share. */
  runSettled(mint: string, run: number, now: number): void {
    const symbol = this.symbol(mint);
    if (!symbol || !this.once(`result:${mint}:${run}`, now)) {
      return;
    }
    const rows = this.db.all(
      `SELECT s.endpoint, r.king, r.payout FROM results r JOIN push_subs s ON s.wallet = r.wallet
        WHERE r.mint = ? AND r.run_number = ? AND s.results = 1`,
      mint,
      run,
    );
    for (const row of rows) {
      const share = (Number(BigInt(str(row, "payout")) / 10_000n) / 100_000).toString();
      this.queue([str(row, "endpoint")], now + 86_400, {
        title: num(row, "king") === 1 ? `You're the King of $${symbol}` : `$${symbol} hit zero`,
        body: share === "0" ? "The run is over." : `Your share of the pot is ${share} SOL.`,
        path: `/coin?mint=${mint}`,
        tag: mint,
      });
    }
  }

  bought(mint: string, creator: string, buyer: string, now: number): void {
    const people = this.db.all(
      "SELECT endpoint FROM push_subs WHERE wallet = ? AND mine = 1",
      creator,
    );
    const symbol = this.symbol(mint);
    const slot = Math.floor(now / MINE_EVERY_SECONDS);
    if (buyer === creator || !symbol || people.length === 0) {
      return;
    }
    if (this.once(`mine:${mint}:${slot}`, now)) {
      this.queue(
        people.map((p) => str(p, "endpoint")),
        now + 3_600,
        {
          title: `Someone bought $${symbol}`,
          body: "Your meemcoin is moving.",
          path: `/coin?mint=${mint}`,
          tag: `mine:${mint}`,
        },
      );
    }
  }

  launched(mint: string, creator: string, now: number): void {
    const symbol = this.symbol(mint);
    if (!symbol || !this.once(`launch:${mint}`, now)) {
      return;
    }
    const people = this.db.all(
      `SELECT s.endpoint FROM push_subs s JOIN follows f ON f.follower = s.wallet
        WHERE f.target = ? AND s.follows = 1`,
      creator,
    );
    const name = this.db.all("SELECT handle FROM profiles WHERE wallet = ?", creator)[0];
    const handle = name ? strOrNull(name, "handle") : null;
    this.queue(
      people.map((p) => str(p, "endpoint")),
      now + 3_600,
      {
        title: `${handle ? `@${handle}` : "Someone you follow"} launched $${symbol}`,
        body: "The clock is already running.",
        path: `/coin?mint=${mint}`,
        tag: `launch:${mint}`,
      },
    );
  }

  /** An agent key prepared a launch for its owner. Only that wallet's browsers hear about it. */
  draftReady(
    draft: {
      readonly id: string;
      readonly wallet: string;
      readonly agent: string;
      readonly symbol: string;
    },
    now: number,
  ): void {
    const people = this.db.all(
      "SELECT endpoint FROM push_subs WHERE wallet = ? AND drafts = 1",
      draft.wallet,
    );
    if (people.length === 0 || !this.once(`draft:${draft.id}`, now)) {
      return;
    }
    this.queue(
      people.map((row) => str(row, "endpoint")),
      now + 86_400,
      {
        title: `${draft.agent} prepared $${draft.symbol}`,
        body: "Review the draft and sign the launch.",
        path: `/launch?draft=${encodeURIComponent(draft.id)}`,
        tag: `draft:${draft.id}`,
      },
    );
  }

  // Sending

  /** When the alarm should next come round for us, or null when there is nothing to say. */
  nextWake(now: number): number | null {
    if (this.db.all("SELECT id FROM push_queue LIMIT 1").length > 0) {
      return now + 1;
    }
    const [next] = this.unannounced(Number.MAX_SAFE_INTEGER);
    return next ? Math.max(now, num(next, "ends_at") - LEAD_SECONDS) : null;
  }

  private async post(row: Row, now: number): Promise<number> {
    const endpoint = str(row, "endpoint");
    const { publicKey, privateKey } = await this.keys();
    const jwk: unknown = JSON.parse(privateKey);
    if (!isRecord(jwk)) {
      throw new Error("The push key is damaged");
    }
    const signer = await crypto.subtle.importKey("jwk", jwk, ECDSA, false, ["sign"]);
    const part = (value: unknown): string => toBase64Url(utf8(JSON.stringify(value)));
    const claims = { aud: new URL(endpoint).origin, exp: now + 43_200, sub: SITE };
    const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part(claims)}`;
    const signature = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      signer,
      utf8(unsigned),
    );
    const token = `${unsigned}.${toBase64Url(new Uint8Array(signature))}`;
    const reply = await this.fetcher(endpoint, {
      method: "POST",
      headers: {
        authorization: `vapid t=${token}, k=${publicKey}`,
        "content-encoding": "aes128gcm",
        "content-type": "application/octet-stream",
        ttl: String(Math.max(30, num(row, "expires_at") - now)),
        urgency: "high",
      },
      body: await encrypt(str(row, "body"), str(row, "p256dh"), str(row, "auth")),
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    return reply.status;
  }

  async drain(now: number): Promise<void> {
    this.db.all("DELETE FROM push_queue WHERE expires_at <= ? OR tries >= ?", now, MAX_TRIES);
    // Long enough to outlive any run, so an old key can't be needed again.
    this.db.all("DELETE FROM push_sent WHERE at < ?", now - 400 * 86_400);
    const rows = this.db.all(
      `SELECT q.*, s.p256dh, s.auth FROM push_queue q JOIN push_subs s ON s.endpoint = q.endpoint
        ORDER BY q.tries, q.id LIMIT ?`,
      BATCH,
    );
    await Promise.all(
      rows.map(async (row) => {
        // Counted before sending: a crash part-way can't turn one notice into many.
        this.db.all("UPDATE push_queue SET tries = tries + 1 WHERE id = ?", num(row, "id"));
        const status = await this.post(row, now).catch(() => 0);
        if (status === 404 || status === 410) {
          this.remove(str(row, "endpoint"));
        } else if (status !== 0 && status !== 429 && status < 500) {
          this.db.all("DELETE FROM push_queue WHERE id = ?", num(row, "id"));
        }
      }),
    );
  }
}
