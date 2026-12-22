/** Usage counts, service health and survival payouts. Counts hold no wallet, address or device id. */
import { big, type Db, num, str, strOrNull } from "./db.ts";
import { HttpError } from "./http.ts";
import type { Fetch } from "./rpc.ts";

export const EVENTS = [
  "view",
  "install_shown",
  "install_accepted",
  "opened_installed",
  "sign_in",
  "quote",
  "trade",
  "launch_start",
  "launch_done",
  "restream",
  "share",
  "client_error",
] as const;
export type EventName = (typeof EVENTS)[number];

export const isEvent = (value: unknown): value is EventName =>
  EVENTS.some((name) => name === value);

export const OPS_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS events (
    day TEXT NOT NULL, name TEXT NOT NULL, count INTEGER NOT NULL, PRIMARY KEY (day, name))`,
  `CREATE TABLE IF NOT EXISTS health (
    service TEXT PRIMARY KEY, ok INTEGER NOT NULL, since INTEGER NOT NULL, at INTEGER NOT NULL,
    detail TEXT)`,
  `CREATE TABLE IF NOT EXISTS payments (
    mint TEXT NOT NULL, run_number INTEGER NOT NULL, wallet TEXT NOT NULL, signature TEXT NOT NULL,
    at INTEGER NOT NULL, PRIMARY KEY (mint, run_number, wallet))`,
];

export type Check = { readonly service: string; readonly ok: boolean; readonly detail: string };
export type Health = Check & { readonly since: number; readonly at: number };

const day = (now: number): string => new Date(now * 1_000).toISOString().slice(0, 10);

export class Ops {
  private readonly db: Db;
  constructor(db: Db) {
    this.db = db;
  }

  count(name: EventName, now: number): void {
    this.db.all(
      `INSERT INTO events VALUES (?, ?, 1)
        ON CONFLICT (day, name) DO UPDATE SET count = count + 1`,
      day(now),
      name,
    );
  }

  /** Stores the checks and returns the services whose state changed, for alerts. */
  saveHealth(checks: readonly Check[], now: number): readonly Check[] {
    const before = new Map(this.health().map((h) => [h.service, h]));
    for (const { service, ok, detail } of checks) {
      const previous = before.get(service);
      const since = previous && previous.ok === ok ? previous.since : now;
      this.db.all(
        `INSERT INTO health VALUES (?, ?, ?, ?, ?) ON CONFLICT (service)
          DO UPDATE SET ok = excluded.ok, since = excluded.since, at = excluded.at,
            detail = excluded.detail`,
        service,
        ok ? 1 : 0,
        since,
        now,
        detail.slice(0, 200),
      );
    }
    return checks.filter(({ service, ok }) => (before.get(service)?.ok ?? true) !== ok);
  }

  health(): readonly Health[] {
    return this.db.all("SELECT * FROM health ORDER BY service").map((row) => ({
      service: str(row, "service"),
      ok: num(row, "ok") === 1,
      since: num(row, "since"),
      at: num(row, "at"),
      detail: strOrNull(row, "detail") ?? "",
    }));
  }

  /** Survival shares of finished runs that have not been paid. */
  unpaid(): readonly {
    readonly mint: string;
    readonly run: number;
    readonly wallet: string;
    readonly lamports: string;
  }[] {
    return this.db
      .all(
        `SELECT r.mint, r.run_number, r.wallet, r.payout FROM results r
          LEFT JOIN payments p
            ON p.mint = r.mint AND p.run_number = r.run_number AND p.wallet = r.wallet
          WHERE p.wallet IS NULL AND r.payout != '0' ORDER BY r.mint, r.run_number LIMIT 500`,
      )
      .map((row) => ({
        mint: str(row, "mint"),
        run: num(row, "run_number"),
        wallet: str(row, "wallet"),
        lamports: str(row, "payout"),
      }));
  }

  markPaid(
    item: { readonly mint: string; readonly run: number; readonly wallet: string },
    signature: string,
    now: number,
  ): void {
    const owed = this.db.all(
      "SELECT payout FROM results WHERE mint = ? AND run_number = ? AND wallet = ?",
      item.mint,
      item.run,
      item.wallet,
    );
    if (owed.length === 0) {
      throw new HttpError(404, "Nothing is owed there");
    }
    this.db.all(
      "INSERT OR IGNORE INTO payments VALUES (?, ?, ?, ?, ?)",
      item.mint,
      item.run,
      item.wallet,
      signature,
      now,
    );
  }

  /** What the treasury vault holds for other people: live pots plus unpaid shares. */
  owedLamports(): bigint {
    const pots = this.db.all("SELECT pot FROM runs WHERE finalised_at IS NULL");
    const unpaid = this.db.all(
      `SELECT r.payout AS pot FROM results r LEFT JOIN payments p
        ON p.mint = r.mint AND p.run_number = r.run_number AND p.wallet = r.wallet
        WHERE p.wallet IS NULL`,
    );
    return [...pots, ...unpaid].reduce((sum, row) => sum + big(row, "pot"), 0n);
  }

  report(now: number) {
    const from = day(now - 13 * 86_400);
    return {
      health: this.health(),
      events: this.db.all("SELECT * FROM events WHERE day >= ? ORDER BY day, name", from),
      owedLamports: this.owedLamports().toString(),
      unpaid: this.unpaid(),
    };
  }
}

/** Discord reads `content`, Slack reads `text`. */
export async function sendAlert(
  fetcher: Fetch,
  url: string,
  changed: readonly Check[],
): Promise<void> {
  const text = changed
    .map((c) => `MEEMS: ${c.service} is ${c.ok ? "back" : "DOWN"} (${c.detail})`)
    .join("\n");
  await fetcher(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content: text, text }),
  });
}

/** Asks each service we depend on one cheap question. */
export async function checkServices(
  fetcher: Fetch,
  rpcUrl: string,
  jupiterKey: string | undefined,
): Promise<readonly Check[]> {
  const ask = async (service: string, run: () => Promise<Response>): Promise<Check> => {
    const started = Date.now();
    try {
      const reply = await run();
      await reply.body?.cancel();
      return { service, ok: reply.ok, detail: `${reply.status} in ${Date.now() - started} ms` };
    } catch (error) {
      return { service, ok: false, detail: error instanceof Error ? error.name : "no answer" };
    }
  };
  const wait = () => AbortSignal.timeout(8_000);
  const sol = "So11111111111111111111111111111111111111112";
  const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  return Promise.all([
    ask("solana", () =>
      fetcher(rpcUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLatestBlockhash", params: [] }),
        signal: wait(),
      }),
    ),
    ask("jupiter", () =>
      fetcher(
        `https://api.jup.ag/swap/v1/quote?inputMint=${sol}&outputMint=${usdc}&amount=1000000`,
        { headers: jupiterKey ? { "x-api-key": jupiterKey } : {}, signal: wait() },
      ),
    ),
  ]);
}
