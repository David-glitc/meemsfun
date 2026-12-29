/** Everything the launchpad remembers, over plain SQL. No network, no Cloudflare types. */
import {
  type CurveTier,
  DEFAULT_CREATOR_SHARE_BPS,
  GRADUATION_LAMPORTS,
  survivedRun,
} from "@meems/protocol/launchpad";
import type {
  AgentKey,
  AmbassadorApplication,
  Board,
  BurnBadge,
  BurnTier,
  Cluster,
  Coin,
  Comment,
  Earnings,
  Holding,
  King,
  Meem,
  Profile,
  Run,
  Standing,
  Trade,
  Venue,
} from "../src/lib/launchpad/types.ts";
import type { LaunchFacts, TradeFacts, Vaults } from "./chain.ts";
import { usdPrice, valueAt } from "./chain.ts";
import { big, type Db, num, numOrNull, type Row, str, strOrNull } from "./db.ts";
import {
  allocatePot,
  type HoldEvent,
  type HoldState,
  type RunWindow,
  rankHolders,
  replayHold,
  type Share,
  shareBps,
} from "./holds.ts";
import { HttpError, isRecord } from "./http.ts";
import { AUTH_WINDOW_SECONDS } from "./keys.ts";

/** Time for trades sent in the last seconds of a run to be reported before it is settled. */
export const SETTLE_GRACE_SECONDS = 30;
const NO_RUN: RunWindow = { startedAt: 0, endsAt: 0 };
const PAGE = 50;

/** Live holds only count up to the last moment MEEMS will check: now, or the end of the last run. */
const LONGEST_HOLD = `MAX(p.longest, CASE WHEN p.span_from IS NULL THEN 0 ELSE
  MIN(?, (SELECT MAX(r.ends_at) FROM runs r WHERE r.mint = p.mint)) - p.span_from END)`;

function storedMeem(raw: string): Meem {
  const value: unknown = JSON.parse(raw);
  const read = (key: string): string | null => {
    const field = isRecord(value) ? value[key] : null;
    return typeof field === "string" ? field : null;
  };
  const kind = read("kind");
  return {
    kind: kind === "POST" || kind === "RATIO" || kind === "GIF" ? kind : "IMAGE",
    mediaUrl: read("mediaUrl"),
    sourceUrl: read("sourceUrl"),
    authorName: read("authorName"),
    authorHandle: read("authorHandle"),
    text: read("text"),
  };
}

const sideOf = (row: Row): "BUY" | "SELL" => (str(row, "side") === "SELL" ? "SELL" : "BUY");
const tierOf = (value: string | null): CurveTier | null =>
  value === "QUICK" || value === "STANDARD" || value === "HIGH" ? value : null;

export type NewCoin = {
  readonly facts: LaunchFacts;
  readonly venue: "MEEMS" | "PUMP";
  readonly tier: CurveTier | null;
  readonly meem: Meem;
  readonly signature: string;
  readonly at: number;
  readonly runSeconds: number | null;
  readonly creatorShareBps: number;
  /** The agent that prepared the launch over MCP, if one did. */
  readonly agent: string | null;
};

export type SettlePlan = {
  readonly mint: string;
  readonly run: number;
  readonly tradeCount: number;
  /** What each holder should still have on-chain, by MEEMS' books. */
  readonly expected: ReadonlyMap<string, bigint>;
};

/** How long a launch an agent prepared waits for somebody to sign it. */
export const DRAFT_SECONDS = 7 * 86_400;

/** Badge tier from share of supply burned: any burn, 0.01%, 0.1%, 1%. */
export function burnTier(shareBps: number): BurnTier {
  return shareBps >= 100 ? "BLAZE" : shareBps >= 10 ? "FLAME" : shareBps >= 1 ? "SPARK" : "ASH";
}

export class Store {
  private readonly db: Db;
  private readonly cluster: Cluster;

  constructor(db: Db, cluster: Cluster) {
    this.db = db;
    this.cluster = cluster;
  }

  private one(query: string, ...params: (string | number | null)[]): Row | null {
    return this.db.all(query, ...params)[0] ?? null;
  }

  private count(query: string, ...params: (string | number)[]): number {
    const row = this.one(query, ...params);
    return row ? (numOrNull(row, "n") ?? 0) : 0;
  }

  /** Marks a signed request as used. A second use is refused. */
  spendNonce(wallet: string, nonce: string, now: number): void {
    this.db.all("DELETE FROM nonces WHERE at < ?", now - 3 * AUTH_WINDOW_SECONDS);
    if (this.one("SELECT at FROM nonces WHERE wallet = ? AND nonce = ?", wallet, nonce)) {
      throw new HttpError(409, "That signed request was already used. Sign again.");
    }
    this.db.all("INSERT INTO nonces VALUES (?, ?, ?)", wallet, nonce, now);
  }

  // Coins and runs

  coinRow(mint: string): Row | null {
    return this.one("SELECT * FROM coins WHERE mint = ?", mint);
  }

  coinRows(): Row[] {
    return this.db.all("SELECT * FROM coins WHERE hidden = 0 ORDER BY created_at DESC LIMIT 1000");
  }

  currentRun(mint: string): Run | null {
    const row = this.one("SELECT * FROM runs WHERE mint = ? ORDER BY number DESC LIMIT 1", mint);
    return row
      ? {
          number: num(row, "number"),
          startedAt: num(row, "started_at"),
          endsAt: num(row, "ends_at"),
          potLamports: str(row, "pot"),
        }
      : null;
  }

  addCoin(coin: NewCoin): void {
    const { facts } = coin;
    this.db.transaction(() => {
      if (
        this.one(
          "SELECT mint FROM coins WHERE mint = ? OR launch_signature = ?",
          facts.mint,
          coin.signature,
        )
      ) {
        throw new HttpError(409, "That coin is already registered");
      }
      this.db.all(
        `INSERT INTO coins (mint, venue, name, symbol, meem, creator, created_at, tier, pool,
          base_vault, quote_vault, launch_signature) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        facts.mint,
        coin.venue,
        facts.name,
        facts.symbol,
        JSON.stringify(coin.meem),
        facts.creator,
        coin.at,
        coin.tier,
        facts.pool,
        facts.baseVault,
        facts.quoteVault,
        coin.signature,
      );
      this.db.all("INSERT INTO splits VALUES (?, ?)", facts.mint, coin.creatorShareBps);
      if (coin.agent !== null) {
        this.db.all("INSERT INTO coin_agents VALUES (?, ?)", facts.mint, coin.agent);
      }
      if (coin.runSeconds !== null) {
        this.startRun(facts.mint, 1, coin.at, coin.runSeconds, 0n);
      }
    });
  }

  addDraft(
    id: string,
    agent: string,
    body: string,
    now: number,
    owner: string | null = null,
  ): void {
    this.db.all("DELETE FROM launch_drafts WHERE at < ?", now - DRAFT_SECONDS);
    this.db.all("DELETE FROM draft_owners WHERE id NOT IN (SELECT id FROM launch_drafts)");
    this.db.all("INSERT OR REPLACE INTO launch_drafts VALUES (?, ?, ?, ?)", id, agent, body, now);
    if (owner !== null) {
      this.db.all("INSERT OR REPLACE INTO draft_owners VALUES (?, ?)", id, owner);
    }
  }

  draft(
    id: string,
    now: number,
  ): { readonly agent: string; readonly body: string; readonly owner: string | null } | null {
    const row = this.one(
      `SELECT d.agent, d.body, o.wallet FROM launch_drafts d
        LEFT JOIN draft_owners o ON o.id = d.id WHERE d.id = ? AND d.at >= ?`,
      id,
      now - DRAFT_SECONDS,
    );
    return row
      ? { agent: str(row, "agent"), body: str(row, "body"), owner: strOrNull(row, "wallet") }
      : null;
  }

  /** Unexpired drafts made by agent keys belonging to this wallet, newest first. */
  drafts(
    owner: string,
    now: number,
  ): {
    readonly id: string;
    readonly agent: string;
    readonly body: string;
    readonly at: number;
  }[] {
    return this.db
      .all(
        `SELECT d.id, d.agent, d.body, d.at FROM launch_drafts d
          JOIN draft_owners o ON o.id = d.id
          WHERE o.wallet = ? AND d.at >= ?
          ORDER BY d.at DESC, d.id DESC`,
        owner,
        now - DRAFT_SECONDS,
      )
      .map((row) => ({
        id: str(row, "id"),
        agent: str(row, "agent"),
        body: str(row, "body"),
        at: num(row, "at"),
      }));
  }

  addAgentKey(key: {
    readonly hash: string;
    readonly wallet: string;
    readonly label: string;
    readonly now: number;
    readonly expiresAt: number;
  }): void {
    this.db.all(
      "INSERT INTO agent_keys (hash, wallet, label, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
      key.hash,
      key.wallet,
      key.label,
      key.now,
      key.expiresAt,
    );
  }

  /** Live keys only. The id shown is the start of the hash, never anything that unlocks. */
  agentKeys(wallet: string, now: number): AgentKey[] {
    return this.db
      .all(
        `SELECT * FROM agent_keys WHERE wallet = ? AND revoked = 0 AND expires_at > ?
          ORDER BY created_at DESC`,
        wallet,
        now,
      )
      .map((row) => ({
        id: str(row, "hash").slice(0, 12),
        label: str(row, "label"),
        createdAt: num(row, "created_at"),
        expiresAt: num(row, "expires_at"),
        lastUsed: numOrNull(row, "last_used"),
      }));
  }

  revokeAgentKey(wallet: string, id: string): boolean {
    return (
      this.db.all(
        "UPDATE agent_keys SET revoked = 1 WHERE wallet = ? AND substr(hash, 1, 12) = ? RETURNING hash",
        wallet,
        id,
      ).length > 0
    );
  }

  /** The wallet a key acts for, if it is live. Marks it used, at most once a minute. */
  agentFor(hash: string, now: number): { readonly wallet: string; readonly label: string } | null {
    const row = this.one(
      "SELECT wallet, label, last_used FROM agent_keys WHERE hash = ? AND revoked = 0 AND expires_at > ?",
      hash,
      now,
    );
    if (!row) {
      return null;
    }
    if ((numOrNull(row, "last_used") ?? 0) < now - 60) {
      this.db.all("UPDATE agent_keys SET last_used = ? WHERE hash = ?", now, hash);
    }
    return { wallet: str(row, "wallet"), label: str(row, "label") };
  }

  private agentOf(mint: string): string | null {
    const row = this.one("SELECT agent FROM coin_agents WHERE mint = ?", mint);
    return row ? str(row, "agent") : null;
  }

  /** The creator's share of the MEEMS fee on buys of this coin. */
  creatorShareBps(mint: string): number {
    const row = this.one("SELECT creator_bps FROM splits WHERE mint = ?", mint);
    return row ? num(row, "creator_bps") : DEFAULT_CREATOR_SHARE_BPS;
  }

  private startRun(mint: string, number: number, at: number, seconds: number, pot: bigint): void {
    this.db.all(
      "INSERT INTO runs (mint, number, started_at, ends_at, pot) VALUES (?, ?, ?, ?, ?)",
      mint,
      number,
      at,
      at + seconds,
      pot.toString(),
    );
  }

  /**
   * Records a verified restream. The run starts now, not at the payment, so a slow report cannot
   * eat time that was paid for. A payment that lost the race is kept for refund, and refused.
   */
  addRestream(r: {
    readonly signature: string;
    readonly mint: string;
    readonly run: number;
    readonly seconds: number;
    readonly payer: string;
    readonly price: bigint;
    readonly survival: bigint;
    readonly paidAt: number;
    readonly now: number;
  }): void {
    if (this.one("SELECT signature FROM restreams WHERE signature = ?", r.signature)) {
      throw new HttpError(409, "That restream was already used");
    }
    const current = this.currentRun(r.mint);
    const applied = current !== null && current.number + 1 === r.run && r.paidAt >= current.endsAt;
    this.db.transaction(() => {
      this.db.all(
        "INSERT INTO restreams VALUES (?, ?, ?, ?, ?, ?, ?)",
        r.signature,
        r.mint,
        r.run,
        r.payer,
        r.price.toString(),
        r.now,
        applied ? 1 : 0,
      );
      if (applied) {
        this.startRun(r.mint, r.run, r.now, r.seconds, r.survival);
      }
    });
    if (!applied) {
      throw new HttpError(
        409,
        "This coin was not waiting for that run. The payment is recorded for the team to refund.",
      );
    }
  }

  vaults(coin: Row): Vaults[] {
    const pair = (base: string | null, quote: string | null): Vaults[] =>
      base && quote ? [{ base, quote }] : [];
    return [
      ...pair(strOrNull(coin, "base_vault"), strOrNull(coin, "quote_vault")),
      ...pair(strOrNull(coin, "graduated_base_vault"), strOrNull(coin, "graduated_quote_vault")),
    ];
  }

  saveCurve(mint: string, reserve: bigint, sqrtPrice: bigint, now: number): void {
    this.db.all(
      "UPDATE coins SET quote_reserve = ?, sqrt_price = ?, chain_at = ? WHERE mint = ?",
      reserve.toString(),
      sqrtPrice.toString(),
      now,
      mint,
    );
  }

  saveGraduated(mint: string, pool: string, sqrtPrice: bigint, vaults: Vaults, now: number): void {
    this.db.all(
      `UPDATE coins SET graduated = 1, graduated_pool = ?, sqrt_price = ?, graduated_base_vault = ?,
        graduated_quote_vault = ?, chain_at = ? WHERE mint = ?`,
      pool,
      sqrtPrice.toString(),
      vaults.base,
      vaults.quote,
      now,
      mint,
    );
  }

  /** Lamports traded per mint over the last day, from verified trades. */
  dayVolumes(now: number): Map<string, bigint> {
    const volumes = new Map<string, bigint>();
    for (const row of this.db.all("SELECT mint, lamports FROM trades WHERE at > ?", now - 86_400)) {
      const mint = str(row, "mint");
      volumes.set(mint, (volumes.get(mint) ?? 0n) + big(row, "lamports"));
    }
    return volumes;
  }

  coin(row: Row, now: number, solMicroUsd: number | null): Coin {
    const mint = str(row, "mint");
    const venue: Venue = str(row, "venue") === "PUMP" ? "PUMP" : "MEEMS";
    const run = this.currentRun(mint);
    const tier = tierOf(strOrNull(row, "tier"));
    const graduated = num(row, "graduated") === 1;
    const reserve = strOrNull(row, "quote_reserve");
    const sqrtPrice = strOrNull(row, "sqrt_price");
    const price =
      sqrtPrice !== null && solMicroUsd !== null
        ? usdPrice(BigInt(sqrtPrice), BigInt(solMicroUsd))
        : null;
    const progress =
      tier && reserve !== null
        ? Number((BigInt(reserve) * 10_000n) / GRADUATION_LAMPORTS[tier])
        : null;
    return {
      mint,
      cluster: this.cluster,
      venue,
      name: str(row, "name"),
      symbol: str(row, "symbol"),
      meem: storedMeem(str(row, "meem")),
      creator: str(row, "creator"),
      createdAt: num(row, "created_at"),
      run,
      alive: venue === "PUMP" || (run !== null && now < run.endsAt),
      king: run ? (this.holders(mint, run, now, 1)[0] ?? null) : null,
      tier,
      creatorShareBps: this.creatorShareBps(mint),
      poolAddress: strOrNull(row, "graduated_pool") ?? str(row, "pool"),
      graduated,
      curveProgressBps: graduated ? 10_000 : progress === null ? null : Math.min(10_000, progress),
      priceUsd: price,
      // Supply is fixed at one billion coins (docs/10-launchpad.md section 1).
      marketCapUsd: price === null ? null : Number(price) * 1_000_000_000,
      volume24hUsd: null,
      change24hPct: null,
      stats: null,
      agent: this.agentOf(mint),
    };
  }

  // Trades and balance-time

  private events(mint: string, wallet: string): HoldEvent[] {
    const fills = this.db
      .all(
        "SELECT * FROM trades WHERE mint = ? AND wallet = ? ORDER BY at, slot, rowid",
        mint,
        wallet,
      )
      .map(
        (row): HoldEvent => ({
          kind: "FILL",
          at: num(row, "at"),
          side: sideOf(row),
          tokens: big(row, "tokens"),
          lamports: big(row, "lamports"),
        }),
      );
    const shortfalls = this.db
      .all("SELECT * FROM shortfalls WHERE mint = ? AND wallet = ? ORDER BY at", mint, wallet)
      .map(
        (row): HoldEvent => ({
          kind: "SHORTFALL",
          at: num(row, "at"),
          balance: big(row, "balance"),
        }),
      );
    // A stable sort keeps fills first when both happened in the same second.
    return [...fills, ...shortfalls].sort((a, b) => a.at - b.at);
  }

  private replay(mint: string, wallet: string, run: RunWindow | null, now: number): HoldState {
    const coin = this.coinRow(mint);
    const excluded = run === null || coin?.["creator"] === wallet;
    return replayHold(this.events(mint, wallet), run ?? NO_RUN, now, excluded);
  }

  private settlePosition(mint: string, wallet: string, now: number): void {
    const run = this.currentRun(mint);
    const state = this.replay(mint, wallet, run, now);
    this.db.all(
      "INSERT OR REPLACE INTO positions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      mint,
      wallet,
      state.position.tokens.toString(),
      state.position.costLamports.toString(),
      state.position.realisedLamports.toString(),
      run?.number ?? 0,
      state.exposure.toString(),
      state.heldSeconds,
      state.spanFrom,
      state.longestClosed,
      now,
      state.soldUntracked ? 1 : 0,
    );
  }

  addTrade(
    trade: TradeFacts & {
      readonly signature: string;
      readonly mint: string;
      readonly at: number;
      readonly slot: number;
      readonly copiedFrom: string | null;
    },
    now: number,
  ): void {
    this.db.transaction(() => {
      if (this.hasTrade(trade.signature)) {
        throw new HttpError(409, "That trade is already recorded");
      }
      if (trade.copiedFrom !== null) {
        const source = this.one("SELECT * FROM trades WHERE signature = ?", trade.copiedFrom);
        if (
          !source ||
          str(source, "mint") !== trade.mint ||
          str(source, "wallet") === trade.wallet ||
          num(source, "at") > trade.at
        ) {
          throw new HttpError(422, "The copied trade is not an earlier trade of this coin");
        }
      }
      // Fees paid while no run is open stay unassigned (run_number NULL) and are owed to nobody yet.
      const run = this.one(
        `SELECT number, pot FROM runs WHERE mint = ? AND started_at <= ? AND ends_at > ?
          AND finalised_at IS NULL`,
        trade.mint,
        trade.at,
        trade.at,
      );
      this.db.all(
        "INSERT INTO trades VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        trade.signature,
        trade.mint,
        trade.wallet,
        trade.side,
        trade.tokens.toString(),
        trade.lamports.toString(),
        trade.at,
        trade.slot,
        trade.copiedFrom,
        trade.survivalLamports.toString(),
        run ? num(run, "number") : null,
      );
      // Once a swap is reported as a MEEMS trade, the display-only pool copy is redundant.
      this.db.all("DELETE FROM market_trades WHERE signature = ?", trade.signature);
      if (trade.creatorLamports > 0n) {
        this.db.all(
          "INSERT INTO creator_fees VALUES (?, ?, ?, ?)",
          trade.signature,
          trade.mint,
          trade.creatorLamports.toString(),
          trade.at,
        );
      }
      if (run) {
        this.db.all(
          "UPDATE runs SET pot = ? WHERE mint = ? AND number = ?",
          (big(run, "pot") + trade.survivalLamports).toString(),
          trade.mint,
          num(run, "number"),
        );
      }
      this.settlePosition(trade.mint, trade.wallet, now);
    });
  }

  hasTrade(signature: string): boolean {
    return this.one("SELECT signature FROM trades WHERE signature = ?", signature) !== null;
  }

  hasTrades(mint: string): boolean {
    return this.tradeCount(mint) > 0;
  }

  /**
   * A swap read from this coin's own pool on Solana, made anywhere (Jupiter, a bot, another site).
   * The curve took its exchange fee, so the survival share of that collected fee joins the pot and
   * the swap counts towards hold-time, exactly like a MEEMS trade with no MEEMS fee (D24).
   */
  addPoolTrade(
    trade: TradeFacts & {
      readonly signature: string;
      readonly mint: string;
      readonly at: number;
      readonly slot: number;
    },
    now: number,
  ): boolean {
    if (this.hasTrade(trade.signature)) {
      return false;
    }
    this.db.transaction(() => {
      this.addTrade({ ...trade, creatorLamports: 0n, copiedFrom: null }, now);
      this.db.all("INSERT OR IGNORE INTO pool_trades VALUES (?)", trade.signature);
    });
    return true;
  }

  /**
   * Moves pool swaps stored before D24 as display-only into the ledger, oldest first, with the
   * survival share their exchange fee carried. Returns how many moved.
   */
  promoteMarketTrades(
    mint: string,
    survivalOf: (side: "BUY" | "SELL", lamports: bigint) => bigint,
    now: number,
  ): number {
    const rows = this.db.all(
      "SELECT * FROM market_trades WHERE mint = ? ORDER BY at ASC, slot ASC",
      mint,
    );
    for (const row of rows) {
      const side = sideOf(row);
      const lamports = big(row, "lamports");
      this.addPoolTrade(
        {
          signature: str(row, "signature"),
          mint,
          wallet: str(row, "wallet"),
          side,
          tokens: big(row, "tokens"),
          lamports,
          survivalLamports: survivalOf(side, lamports),
          creatorLamports: 0n,
          at: num(row, "at"),
          slot: num(row, "slot"),
        },
        now,
      );
    }
    return rows.length;
  }

  /** Stores a pool swap read from Solana for display only (coins whose pool we do not account). */
  addMarketTrade(
    trade: {
      readonly signature: string;
      readonly mint: string;
      readonly wallet: string;
      readonly side: "BUY" | "SELL";
      readonly tokens: bigint;
      readonly lamports: bigint;
      readonly at: number;
      readonly slot: number;
    },
    now: number,
  ): boolean {
    if (this.hasTrade(trade.signature) || this.hasMarketTrade(trade.signature)) {
      return false;
    }
    this.db.all(
      `INSERT OR IGNORE INTO market_trades
        (signature, mint, wallet, side, tokens, lamports, at, slot, read_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      trade.signature,
      trade.mint,
      trade.wallet,
      trade.side,
      trade.tokens.toString(),
      trade.lamports.toString(),
      trade.at,
      trade.slot,
      now,
    );
    return true;
  }

  hasMarketTrade(signature: string): boolean {
    return this.one("SELECT signature FROM market_trades WHERE signature = ?", signature) !== null;
  }

  marketTrades(mint: string): Trade[] {
    return this.db
      .all(
        `SELECT t.*, c.symbol, p.handle FROM market_trades t JOIN coins c ON c.mint = t.mint
          LEFT JOIN profiles p ON p.wallet = t.wallet
          WHERE t.mint = ? AND c.hidden = 0 ORDER BY t.at DESC, t.slot DESC LIMIT 200`,
        mint,
      )
      .map((row) => ({
        signature: str(row, "signature"),
        mint: str(row, "mint"),
        symbol: str(row, "symbol"),
        wallet: str(row, "wallet"),
        handle: strOrNull(row, "handle"),
        side: sideOf(row),
        tokens: str(row, "tokens"),
        lamports: str(row, "lamports"),
        at: num(row, "at"),
        copiedFrom: null,
        source: "POOL" as const,
      }));
  }

  /** Every trade shown on a coin page: the MEEMS ledger plus on-chain pool swaps. */
  allTrades(mint: string): Trade[] {
    return [...this.trades({ mint }), ...this.marketTrades(mint)]
      .sort((a, b) => b.at - a.at)
      .slice(0, 200);
  }

  private liveShares(mint: string, run: Run, now: number): Share[] {
    return this.db.all("SELECT * FROM positions WHERE mint = ?", mint).map((row) => {
      const sameRun = num(row, "run_number") === run.number;
      const from = Math.max(num(row, "settled_at"), run.startedAt);
      const seconds =
        numOrNull(row, "span_from") === null ? 0 : Math.max(0, Math.min(now, run.endsAt) - from);
      return {
        wallet: str(row, "wallet"),
        exposure: (sameRun ? big(row, "exposure") : 0n) + big(row, "tokens") * BigInt(seconds),
        heldSeconds: (sameRun ? num(row, "held") : 0) + seconds,
      };
    });
  }

  holders(mint: string, run: Run, now: number, limit = PAGE): King[] {
    const ranked = rankHolders(this.liveShares(mint, run, now));
    const total = ranked.reduce((sum, s) => sum + s.exposure, 0n);
    return ranked.slice(0, limit).map((s) => ({
      wallet: s.wallet,
      handle: this.handleOf(s.wallet),
      heldSeconds: s.heldSeconds,
      shareBps: shareBps(s.exposure, total),
    }));
  }

  // Settling a finished run

  nextSettlement(): number | null {
    const row = this.one("SELECT MIN(ends_at) AS n FROM runs WHERE finalised_at IS NULL");
    const endsAt = row ? numOrNull(row, "n") : null;
    return endsAt === null ? null : endsAt + SETTLE_GRACE_SECONDS;
  }

  dueRuns(now: number): { readonly mint: string; readonly run: number }[] {
    return this.db
      .all(
        "SELECT mint, number FROM runs WHERE finalised_at IS NULL AND ends_at <= ? ORDER BY ends_at LIMIT 10",
        now - SETTLE_GRACE_SECONDS,
      )
      .map((row) => ({ mint: str(row, "mint"), run: num(row, "number") }));
  }

  private tradeCount(mint: string): number {
    return this.count("SELECT COUNT(*) AS n FROM trades WHERE mint = ?", mint);
  }

  private runStates(
    mint: string,
    number: number,
    now: number,
  ): {
    readonly row: Row;
    readonly window: RunWindow;
    readonly states: readonly (Share & { readonly state: HoldState })[];
  } {
    const row = this.one("SELECT * FROM runs WHERE mint = ? AND number = ?", mint, number);
    if (!row) {
      throw new Error("No such run");
    }
    const window = { startedAt: num(row, "started_at"), endsAt: num(row, "ends_at") };
    const states = this.db
      .all("SELECT DISTINCT wallet FROM trades WHERE mint = ? AND at < ?", mint, window.endsAt)
      .map((r) => {
        const wallet = str(r, "wallet");
        const state = this.replay(mint, wallet, window, now);
        return { wallet, state, exposure: state.exposure, heldSeconds: state.heldSeconds };
      });
    return { row, window, states };
  }

  planSettlement(mint: string, run: number, now: number): SettlePlan {
    const { states } = this.runStates(mint, run, now);
    return {
      mint,
      run,
      tradeCount: this.tradeCount(mint),
      expected: new Map(
        states
          .filter((s) => s.exposure > 0n && s.state.position.tokens > 0n)
          .map((s) => [s.wallet, s.state.position.tokens]),
      ),
    };
  }

  /**
   * Closes a run with balances read from Solana. Returns false, changing nothing, when trades
   * arrived while the balances were being read. sum(payouts) + remainder = pot.
   */
  settleRun(plan: SettlePlan, balances: ReadonlyMap<string, bigint>, now: number): boolean {
    return this.db.transaction(() => {
      if (this.tradeCount(plan.mint) !== plan.tradeCount) {
        return false;
      }
      for (const [wallet, expected] of plan.expected) {
        const balance = balances.get(wallet);
        if (balance === undefined) {
          throw new Error("A holder's balance was not read");
        }
        if (balance < expected) {
          this.db.all(
            "INSERT INTO shortfalls VALUES (?, ?, ?, ?)",
            plan.mint,
            wallet,
            now,
            balance.toString(),
          );
          this.settlePosition(plan.mint, wallet, now);
        }
      }
      const { row, window, states } = this.runStates(plan.mint, plan.run, now);
      if (numOrNull(row, "finalised_at") !== null) {
        return true;
      }
      // D25: only holders to zero are paid. King stays a title for the most balance-time.
      const ranked = rankHolders(states).map((s) => {
        const from = s.state.heldThroughEndFrom;
        const survived =
          from !== null && survivedRun({ from, to: null }, window.startedAt, window.endsAt);
        return { ...s, survived };
      });
      const { payouts, remainder } = allocatePot(
        big(row, "pot"),
        ranked.map((s) => (s.survived ? s.state.kept : 0n)),
      );
      ranked.forEach((s, i) => {
        this.db.all(
          "INSERT INTO results VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          plan.mint,
          plan.run,
          s.wallet,
          s.exposure.toString(),
          s.heldSeconds,
          s.survived ? 1 : 0,
          i === 0 ? 1 : 0,
          (payouts[i] ?? 0n).toString(),
        );
      });
      this.db.all(
        "UPDATE runs SET finalised_at = ?, remainder = ? WHERE mint = ? AND number = ?",
        now,
        remainder.toString(),
        plan.mint,
        plan.run,
      );
      return true;
    });
  }

  // People

  handleOf(wallet: string): string | null {
    const row = this.one("SELECT handle FROM profiles WHERE wallet = ?", wallet);
    return row ? str(row, "handle") : null;
  }

  walletOf(walletOrHandle: string): string | null {
    const row = this.one(
      "SELECT wallet FROM profiles WHERE handle = ?",
      walletOrHandle.toLowerCase(),
    );
    return row ? str(row, "wallet") : null;
  }

  saveProfile(p: {
    readonly wallet: string;
    readonly handle: string;
    readonly name: string | null;
    readonly bio: string | null;
    readonly avatarUrl: string | null;
    readonly now: number;
  }): void {
    const owner = this.walletOf(p.handle);
    if (owner !== null && owner !== p.wallet) {
      throw new HttpError(409, "That handle is taken");
    }
    this.db.all(
      `INSERT INTO profiles VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (wallet) DO UPDATE SET
        handle = excluded.handle, bio = excluded.bio, avatar_url = excluded.avatar_url`,
      p.wallet,
      p.handle,
      p.bio,
      null,
      p.avatarUrl,
      p.now,
    );
    if (p.name === null) {
      this.db.all("DELETE FROM profile_names WHERE wallet = ?", p.wallet);
    } else {
      this.db.all("INSERT OR REPLACE INTO profile_names VALUES (?, ?)", p.wallet, p.name);
    }
  }

  /** One X account belongs to one person: proving it again moves it to their current wallets. */
  proveX(wallets: readonly string[], handle: string, now: number): void {
    this.db.transaction(() => {
      this.db.all("DELETE FROM x_accounts WHERE handle = ?", handle);
      for (const wallet of wallets) {
        this.db.all("INSERT OR REPLACE INTO x_accounts VALUES (?, ?, ?)", wallet, handle, now);
      }
    });
  }

  profile(wallet: string, now: number): Profile {
    const row = this.one("SELECT * FROM profiles WHERE wallet = ?", wallet);
    const named = this.one("SELECT name FROM profile_names WHERE wallet = ?", wallet);
    const x = this.one("SELECT handle FROM x_accounts WHERE wallet = ?", wallet);
    return {
      wallet,
      name: named ? str(named, "name") : null,
      handle: row ? str(row, "handle") : null,
      bio: row ? strOrNull(row, "bio") : null,
      avatarUrl: row ? strOrNull(row, "avatar_url") : null,
      xHandle: x ? str(x, "handle") : null,
      joinedAt: row ? num(row, "joined_at") : null,
      followers: this.count("SELECT COUNT(*) AS n FROM follows WHERE target = ?", wallet),
      following: this.count("SELECT COUNT(*) AS n FROM follows WHERE follower = ?", wallet),
      coinsCreated: this.count(
        "SELECT COUNT(*) AS n FROM coins WHERE creator = ? AND hidden = 0",
        wallet,
      ),
      runsSurvived: this.count("SELECT SUM(survived) AS n FROM results WHERE wallet = ?", wallet),
      longestHoldSeconds: Math.max(
        0,
        this.count(
          `SELECT MAX(${LONGEST_HOLD}) AS n FROM positions p WHERE p.wallet = ?`,
          now,
          wallet,
        ),
      ),
      crowns: this.count("SELECT SUM(king) AS n FROM results WHERE wallet = ?", wallet),
      badges: this.badges(wallet),
    };
  }

  /** Records a burn verified on Solana. False when that transaction was already counted. */
  addBurn(burn: {
    readonly signature: string;
    readonly wallet: string;
    readonly mint: string;
    readonly tokens: bigint;
    readonly shareBps: number;
    readonly at: number;
  }): boolean {
    if (this.one("SELECT 1 AS n FROM burns WHERE signature = ?", burn.signature)) {
      return false;
    }
    this.db.all(
      "INSERT INTO burns VALUES (?, ?, ?, ?, ?, ?)",
      burn.signature,
      burn.wallet,
      burn.mint,
      burn.tokens.toString(),
      burn.shareBps,
      burn.at,
    );
    return true;
  }

  /** One badge per coin, from every burn of it added up. */
  badges(wallet: string): readonly BurnBadge[] {
    const totals = new Map<string, { tokens: bigint; shareBps: number; at: number }>();
    for (const row of this.db.all(
      "SELECT mint, tokens, share_bps, at FROM burns WHERE wallet = ? ORDER BY at",
      wallet,
    )) {
      const mint = str(row, "mint");
      const before = totals.get(mint) ?? { tokens: 0n, shareBps: 0, at: 0 };
      totals.set(mint, {
        tokens: before.tokens + big(row, "tokens"),
        shareBps: Math.min(10_000, before.shareBps + num(row, "share_bps")),
        at: num(row, "at"),
      });
    }
    return [...totals.entries()]
      .map(([mint, total]) => {
        const coin = this.one("SELECT symbol, meem FROM coins WHERE mint = ?", mint);
        return {
          mint,
          symbol: coin ? str(coin, "symbol") : "",
          mediaUrl: coin ? storedMeem(str(coin, "meem")).mediaUrl : null,
          tokens: total.tokens.toString(),
          shareBps: total.shareBps,
          tier: burnTier(total.shareBps),
          at: total.at,
        };
      })
      .sort((a, b) => b.shareBps - a.shareBps || b.at - a.at)
      .slice(0, 24);
  }

  setFollow(follower: string, target: string, following: boolean): void {
    this.db.all(
      following
        ? "INSERT OR IGNORE INTO follows VALUES (?, ?)"
        : "DELETE FROM follows WHERE follower = ? AND target = ?",
      follower,
      target,
    );
  }

  holdings(wallet: string): Holding[] {
    return this.db
      .all(
        `SELECT p.*, c.symbol, c.meem, c.sqrt_price FROM positions p JOIN coins c ON c.mint = p.mint
          WHERE p.wallet = ? ORDER BY p.settled_at DESC LIMIT 200`,
        wallet,
      )
      .map((row) => {
        const sqrtPrice = strOrNull(row, "sqrt_price");
        const tokens = big(row, "tokens");
        return {
          mint: str(row, "mint"),
          symbol: str(row, "symbol"),
          mediaUrl: storedMeem(str(row, "meem")).mediaUrl,
          tokens: tokens.toString(),
          costLamports: str(row, "cost"),
          realisedLamports: str(row, "realised"),
          valueLamports: sqrtPrice === null ? null : valueAt(BigInt(sqrtPrice), tokens).toString(),
        };
      });
  }

  trades(filter: { mint?: string; wallet?: string; signature?: string } = {}): Trade[] {
    const [column, value] = Object.entries(filter)[0] ?? ["1", 1];
    return this.db
      .all(
        `SELECT t.*, c.symbol, p.handle, pt.signature AS pool FROM trades t
          JOIN coins c ON c.mint = t.mint
          LEFT JOIN profiles p ON p.wallet = t.wallet
          LEFT JOIN pool_trades pt ON pt.signature = t.signature
          WHERE ${column === "1" ? "1" : `t.${column}`} = ? AND c.hidden = 0
          ORDER BY t.at DESC, t.slot DESC LIMIT 200`,
        value,
      )
      .map((row) => ({
        signature: str(row, "signature"),
        mint: str(row, "mint"),
        symbol: str(row, "symbol"),
        wallet: str(row, "wallet"),
        handle: strOrNull(row, "handle"),
        side: sideOf(row),
        tokens: str(row, "tokens"),
        lamports: str(row, "lamports"),
        at: num(row, "at"),
        copiedFrom: strOrNull(row, "copied_from"),
        source: strOrNull(row, "pool") === null ? ("MEEMS" as const) : ("POOL" as const),
      }));
  }

  private burnTrades(filter: { wallet?: string } = {}): Trade[] {
    const [column, value] = Object.entries(filter)[0] ?? ["1", 1];
    return this.db
      .all(
        `SELECT b.*, c.symbol, p.handle FROM burns b
          JOIN coins c ON c.mint = b.mint
          LEFT JOIN profiles p ON p.wallet = b.wallet
          WHERE ${column === "1" ? "1" : `b.${column}`} = ? AND c.hidden = 0
          ORDER BY b.at DESC LIMIT 200`,
        value,
      )
      .map((row) => ({
        signature: str(row, "signature"),
        mint: str(row, "mint"),
        symbol: str(row, "symbol"),
        wallet: str(row, "wallet"),
        handle: strOrNull(row, "handle"),
        side: "BURN" as const,
        tokens: str(row, "tokens"),
        lamports: "0",
        at: num(row, "at"),
        copiedFrom: null,
        source: "MEEMS" as const,
      }));
  }

  /** Verified buys, sells, and burns, ordered newest first. */
  activity(filter: { wallet?: string } = {}): Trade[] {
    return [...this.trades(filter), ...this.burnTrades(filter)]
      .sort((a, b) => b.at - a.at)
      .slice(0, 200);
  }

  coinRowsBy(wallet: string): Row[] {
    return this.db.all(
      "SELECT * FROM coins WHERE creator = ? AND hidden = 0 ORDER BY created_at DESC LIMIT 100",
      wallet,
    );
  }

  /** Wallets that asked to be first when $MEEMS staking opens, in the order they asked. */
  joinWhitelist(wallet: string, now: number): void {
    this.db.all("INSERT OR IGNORE INTO whitelist VALUES (?, ?)", wallet, now);
  }

  whitelist(): readonly { readonly wallet: string; readonly at: number }[] {
    return this.db
      .all("SELECT wallet, at FROM whitelist ORDER BY at, rowid")
      .map((row) => ({ wallet: str(row, "wallet"), at: num(row, "at") }));
  }

  /** One application per wallet; applying again replaces it. */
  applyAmbassador(wallet: string, form: AmbassadorApplication, now: number): void {
    this.db.all(
      "INSERT OR REPLACE INTO ambassadors VALUES (?, ?, ?, ?, ?, ?, ?)",
      wallet,
      form.x,
      form.telegram,
      form.region,
      form.audience,
      form.plan,
      now,
    );
  }

  ambassadors(): readonly (AmbassadorApplication & {
    readonly wallet: string;
    readonly at: number;
  })[] {
    return this.db.all("SELECT * FROM ambassadors ORDER BY at, rowid").map((row) => {
      return {
        wallet: str(row, "wallet"),
        x: str(row, "x"),
        telegram: strOrNull(row, "telegram"),
        region: str(row, "region"),
        audience: str(row, "audience"),
        plan: str(row, "plan"),
        at: num(row, "at"),
      };
    });
  }

  isAmbassadorApplicant(wallet: string): boolean {
    return this.one("SELECT wallet FROM ambassadors WHERE wallet = ?", wallet) !== null;
  }

  whitelistCount(): number {
    const row = this.one("SELECT COUNT(*) AS total FROM whitelist");
    return row ? num(row, "total") : 0;
  }

  isWhitelisted(wallet: string): boolean {
    return this.one("SELECT wallet FROM whitelist WHERE wallet = ?", wallet) !== null;
  }

  /** What MEEMS has brought this wallet: fees from coins it made, and pots it stayed for. */
  earnings(wallet: string): Earnings {
    const fees = this.db.all(
      `SELECT f.mint, f.lamports FROM creator_fees f JOIN coins c ON c.mint = f.mint
        WHERE c.creator = ?`,
      wallet,
    );
    const made = new Map<string, { lamports: bigint; buys: number }>();
    for (const row of fees) {
      const sum = made.get(str(row, "mint")) ?? { lamports: 0n, buys: 0 };
      made.set(str(row, "mint"), {
        lamports: sum.lamports + big(row, "lamports"),
        buys: sum.buys + 1,
      });
    }
    const coins = this.db
      .all(
        `SELECT mint, symbol, meem FROM coins WHERE creator = ? AND venue = 'MEEMS' AND hidden = 0
          ORDER BY created_at DESC LIMIT 100`,
        wallet,
      )
      .map((row) => {
        const mint = str(row, "mint");
        const { lamports, buys } = made.get(mint) ?? { lamports: 0n, buys: 0 };
        return {
          mint,
          symbol: str(row, "symbol"),
          mediaUrl: storedMeem(str(row, "meem")).mediaUrl,
          lamports: lamports.toString(),
          buys,
        };
      });
    const pots = this.db
      .all(
        `SELECT r.mint, r.run_number, r.king, r.payout, c.symbol, c.meem, p.signature
          FROM results r JOIN coins c ON c.mint = r.mint
          LEFT JOIN payments p
            ON p.mint = r.mint AND p.run_number = r.run_number AND p.wallet = r.wallet
          WHERE r.wallet = ? AND r.payout <> '0' ORDER BY c.created_at DESC LIMIT 200`,
        wallet,
      )
      .map((row) => ({
        mint: str(row, "mint"),
        run: num(row, "run_number"),
        symbol: str(row, "symbol"),
        mediaUrl: storedMeem(str(row, "meem")).mediaUrl,
        king: num(row, "king") === 1,
        lamports: str(row, "payout"),
        paidSignature: strOrNull(row, "signature"),
      }));
    return { coins, pots };
  }

  /** Coins moved in from another wallet have no known cost, so those positions are not ranked. */
  private readonly realisedRows = `SELECT p.wallet, p.realised FROM positions p
    JOIN coins c ON c.mint = p.mint WHERE c.venue = 'MEEMS' AND c.creator <> p.wallet
    AND p.realised <> '0' AND p.sold_untracked = 0`;

  private realised(wallet: string): bigint {
    return this.db
      .all(`${this.realisedRows} AND p.wallet = ?`, wallet)
      .reduce((sum, row) => sum + big(row, "realised"), 0n);
  }

  private boardWallets(board: Board, now: number): string[] {
    if (board === "TRADERS") {
      const totals = new Map<string, bigint>();
      for (const row of this.db.all(this.realisedRows)) {
        const wallet = str(row, "wallet");
        totals.set(wallet, (totals.get(wallet) ?? 0n) + big(row, "realised"));
      }
      return [...totals]
        .filter(([, total]) => total > 0n)
        .sort(([, a], [, b]) => (a > b ? -1 : a < b ? 1 : 0))
        .map(([wallet]) => wallet);
    }
    const queries: Readonly<Record<Exclude<Board, "TRADERS">, string>> = {
      SURVIVORS: `SELECT wallet FROM results GROUP BY wallet HAVING SUM(survived) > 0
        ORDER BY SUM(survived) DESC, SUM(held) DESC, wallet LIMIT ${PAGE}`,
      KINGS: `SELECT wallet FROM results GROUP BY wallet HAVING SUM(king) > 0
        ORDER BY SUM(king) DESC, SUM(held) DESC, wallet LIMIT ${PAGE}`,
      HOLDERS: `SELECT wallet, MAX(${LONGEST_HOLD}) AS best FROM positions p GROUP BY wallet
        HAVING best > 0 ORDER BY best DESC, wallet LIMIT ${PAGE}`,
      CREATORS: `SELECT c.creator AS wallet FROM runs r JOIN coins c ON c.mint = r.mint
        WHERE r.finalised_at IS NOT NULL AND c.hidden = 0 GROUP BY c.creator
        ORDER BY COUNT(*) DESC, (SELECT COALESCE(SUM(x.survived), 0) FROM results x
          JOIN coins k ON k.mint = x.mint WHERE k.creator = c.creator) DESC, c.creator LIMIT ${PAGE}`,
    };
    const params = board === "HOLDERS" ? [now] : [];
    return this.db.all(queries[board], ...params).map((row) => str(row, "wallet"));
  }

  standings(board: Board, now: number): Standing[] {
    return this.boardWallets(board, now)
      .slice(0, PAGE)
      .map((wallet, i) => {
        const profile = this.profile(wallet, now);
        return {
          rank: i + 1,
          profile,
          runsSurvived: profile.runsSurvived,
          longestHoldSeconds: profile.longestHoldSeconds,
          crowns: profile.crowns,
          realisedLamports: this.realised(wallet).toString(),
          runsCompleted: this.count(
            `SELECT COUNT(*) AS n FROM runs r JOIN coins c ON c.mint = r.mint
              WHERE c.creator = ? AND r.finalised_at IS NOT NULL`,
            wallet,
          ),
        };
      });
  }

  // Comments, reports, media and metadata

  comments(mint: string, id?: number): Comment[] {
    return this.db
      .all(
        `SELECT c.*, p.handle, p.avatar_url, n.name, x.handle AS x_handle, r.reaction,
            (SELECT CAST(tokens AS INTEGER) > 0 FROM positions
              WHERE positions.mint = c.mint AND positions.wallet = c.wallet) AS holds
          FROM comments c
          LEFT JOIN profiles p ON p.wallet = c.wallet
          LEFT JOIN profile_names n ON n.wallet = c.wallet
          LEFT JOIN x_accounts x ON x.wallet = c.wallet
          LEFT JOIN comment_reactions r ON r.comment_id = c.id
          WHERE c.mint = ? AND c.hidden = 0 ${id === undefined ? "" : "AND c.id = ?"}
          ORDER BY c.id DESC LIMIT 100`,
        ...(id === undefined ? [mint] : [mint, id]),
      )
      .map((row) => ({
        id: num(row, "id"),
        mint: str(row, "mint"),
        wallet: str(row, "wallet"),
        handle: strOrNull(row, "handle"),
        name: strOrNull(row, "name"),
        avatarUrl: strOrNull(row, "avatar_url"),
        xHandle: strOrNull(row, "x_handle"),
        holds: row["holds"] === 1,
        reaction: strOrNull(row, "reaction"),
        text: str(row, "text"),
        at: num(row, "at"),
      }));
  }

  addComment(
    mint: string,
    wallet: string,
    body: string,
    now: number,
    reaction: string | null = null,
  ): Comment {
    const row = this.one(
      "INSERT INTO comments (mint, wallet, text, at) VALUES (?, ?, ?, ?) RETURNING id",
      mint,
      wallet,
      body,
      now,
    );
    if (row && reaction !== null) {
      this.db.all(
        "INSERT INTO comment_reactions (comment_id, reaction) VALUES (?, ?)",
        num(row, "id"),
        reaction,
      );
    }
    const comment = row ? this.comments(mint, num(row, "id"))[0] : undefined;
    if (!comment) {
      throw new Error("The comment was not stored");
    }
    return comment;
  }

  addReport(kind: string, target: string, wallet: string, reason: string, now: number): void {
    this.db.all(
      "INSERT OR IGNORE INTO reports (kind, target, wallet, reason, at) VALUES (?, ?, ?, ?, ?)",
      kind,
      target,
      wallet,
      reason,
      now,
    );
  }

  /** What an operator needs to act on: reports, and restream payments that bought nothing. */
  operatorQueue(): { readonly reports: Row[]; readonly refunds: Row[] } {
    return {
      reports: this.db.all(
        `SELECT kind, target, COUNT(*) AS reports, MAX(reason) AS reason, MAX(at) AS at FROM reports
          GROUP BY kind, target ORDER BY reports DESC, at DESC LIMIT 200`,
      ),
      refunds: this.db.all("SELECT * FROM restreams WHERE applied = 0 ORDER BY at DESC LIMIT 200"),
    };
  }

  setHidden(kind: "coin" | "media" | "comment", target: string, hidden: boolean): void {
    const flag = hidden ? 1 : 0;
    const query = {
      coin: "UPDATE coins SET hidden = ? WHERE mint = ? RETURNING hidden",
      media: "UPDATE media SET hidden = ? WHERE hash = ? RETURNING hidden",
      comment: "UPDATE comments SET hidden = ? WHERE id = CAST(? AS INTEGER) RETURNING hidden",
    }[kind];
    if (!this.one(query, flag, target)) {
      throw new HttpError(404, `No such ${kind}`);
    }
  }

  hasMedia(hash: string): boolean {
    return this.one("SELECT hash FROM media WHERE hash = ? AND hidden = 0", hash) !== null;
  }

  addMedia(hash: string, type: string, bytes: ArrayBuffer, now: number): void {
    this.db.all(
      "INSERT OR IGNORE INTO media (hash, type, bytes, at) VALUES (?, ?, ?, ?)",
      hash,
      type,
      bytes,
      now,
    );
  }

  media(hash: string): { readonly type: string; readonly bytes: Uint8Array<ArrayBuffer> } | null {
    const row = this.one("SELECT type, bytes FROM media WHERE hash = ? AND hidden = 0", hash);
    const bytes = row?.["bytes"];
    if (!row || !(bytes instanceof ArrayBuffer || bytes instanceof Uint8Array)) {
      return null;
    }
    return { type: str(row, "type"), bytes: new Uint8Array(bytes) };
  }

  addMetadata(hash: string, body: string, meem: Meem, runTier: string | null, now: number): void {
    this.db.all(
      "INSERT OR IGNORE INTO metadata VALUES (?, ?, ?, ?, ?)",
      hash,
      body,
      JSON.stringify(meem),
      runTier,
      now,
    );
  }

  metadata(hash: string): {
    readonly body: string;
    readonly meem: Meem;
    readonly runTier: string | null;
  } | null {
    const row = this.one("SELECT * FROM metadata WHERE hash = ?", hash);
    return row
      ? {
          body: str(row, "body"),
          meem: storedMeem(str(row, "meem")),
          runTier: strOrNull(row, "run_tier"),
        }
      : null;
  }

  cached(key: string): { readonly body: string; readonly at: number } | null {
    const row = this.one("SELECT body, at FROM cache WHERE key = ?", key);
    return row ? { body: str(row, "body"), at: num(row, "at") } : null;
  }

  saveCache(key: string, body: string, now: number): void {
    this.db.all("DELETE FROM cache WHERE at < ?", now - 86_400);
    this.db.all("INSERT OR REPLACE INTO cache VALUES (?, ?, ?)", key, body, now);
  }
}
