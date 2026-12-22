/** Cloudflare wrapper: SQLite storage, the alarm (settlement and health checks) and the rate-limit check for proxies. */
import { Launchpad } from "./api.ts";
import { type Db, type Row, SCHEMA, type SqlValue } from "./db.ts";
import { type Env, readConfig } from "./env.ts";
import { errorResponse, isAddress, json } from "./http.ts";
import { SqlMediaStore } from "./media.ts";
import { checkServices, isEvent, OPS_SCHEMA, Ops, sendAlert } from "./ops.ts";
import { migratePush, PUSH_SCHEMA, Push } from "./push.ts";
import { solanaRpc } from "./rpc.ts";
import { Store } from "./store.ts";

type DurableState = {
  readonly storage: {
    readonly sql: { exec(query: string, ...params: SqlValue[]): { toArray(): Row[] } };
    transactionSync<T>(work: () => T): T;
    setAlarm(time: number): Promise<void>;
  };
  readonly waitUntil?: (promise: Promise<unknown>) => void;
};

const HEALTH_EVERY_SECONDS = 300;
const PROXY_LIMITS: Readonly<Record<string, number>> = { rpc: 240, swap: 40, event: 60 };

const nowSeconds = (): number => Math.floor(Date.now() / 1_000);
const fetcher = (url: string, init?: RequestInit): Promise<Response> => fetch(url, init);

export class LaunchpadObject {
  private readonly launchpad: Launchpad;
  private readonly ops: Ops;
  private readonly env: Env;
  private readonly storage: DurableState["storage"];
  /** When settlement next needs the alarm. The object has one alarm, shared with health checks. */
  private settleAt = Number.POSITIVE_INFINITY;
  private healthAt: number;

  constructor(state: DurableState, env: Env) {
    const { storage } = state;
    this.storage = storage;
    this.env = env;
    const db: Db = {
      all: (query, ...params) => storage.sql.exec(query, ...params).toArray(),
      transaction: (work) => storage.transactionSync(work),
    };
    for (const statement of [...SCHEMA, ...OPS_SCHEMA, ...PUSH_SCHEMA]) {
      db.all(statement);
    }
    migratePush(db);
    this.ops = new Ops(db);
    const last = Math.max(0, ...this.ops.health().map(({ at }) => at));
    this.healthAt = Math.max(nowSeconds() + 1, last + HEALTH_EVERY_SECONDS);
    const config = readConfig(env);
    this.launchpad = new Launchpad({
      store: new Store(db, config.cluster),
      ops: this.ops,
      push: new Push(db, fetcher),
      media: new SqlMediaStore(db),
      config,
      rpc: solanaRpc(config.rpcUrls, fetcher),
      fetcher,
      jupiterKey: env.JUPITER_API_KEY,
      adminToken: env.ADMIN_TOKEN,
      now: nowSeconds,
      wakeAt: (seconds) => {
        this.settleAt = seconds;
        this.setAlarm();
      },
      waitUntil: (promise) => {
        state.waitUntil?.(promise);
      },
    });
    this.setAlarm();
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    // Only the Worker can reach /internal: it forwards nothing but /api paths from outside.
    if (url.pathname === "/internal/limit") {
      try {
        const bucket = url.searchParams.get("bucket") ?? "";
        const ip = url.searchParams.get("ip") ?? "local";
        this.launchpad.limit(`${bucket}:${ip}`, PROXY_LIMITS[bucket] ?? 0, 60);
        this.launchpad.assertTradable(url.searchParams.getAll("mint").filter(isAddress));
        const event = url.searchParams.get("event");
        if (isEvent(event)) {
          this.ops.count(event, nowSeconds());
        }
        return new Response(null, { status: 204 });
      } catch (error) {
        return errorResponse(error);
      }
    }
    if (url.pathname === "/internal/health") {
      return json(this.ops.health());
    }
    return this.launchpad.handle(request);
  }

  private setAlarm(): void {
    void this.storage.setAlarm(Math.min(this.settleAt, this.healthAt) * 1_000);
  }

  async alarm(): Promise<void> {
    const checking = nowSeconds() >= this.healthAt;
    if (checking) {
      this.healthAt = nowSeconds() + HEALTH_EVERY_SECONDS;
    }
    // The next alarm is set before any work, so a failure below can never stop the clock.
    this.settleAt = Number.POSITIVE_INFINITY;
    this.setAlarm();
    // Runs on every alarm: cheap when nothing is due, and it asks for its own next one.
    await this.launchpad.settleDueRuns();
    if (checking) {
      await this.checkHealth();
    }
  }

  private async checkHealth(): Promise<void> {
    const [rpcUrl = ""] = readConfig(this.env).rpcUrls;
    const checks = await checkServices(fetcher, rpcUrl, this.env.JUPITER_API_KEY);
    const changed = this.ops.saveHealth(checks, nowSeconds());
    if (this.env.ALERT_WEBHOOK && changed.length > 0) {
      await sendAlert(fetcher, this.env.ALERT_WEBHOOK, changed);
    }
  }
}
