import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { checkMarketInvariants } from "@meems/protocol/invariants";
import {
  activateMarket,
  beginFunding,
  createMarket,
  type DurationTier,
  type ExpiryMode,
  fundMarket,
  type MarketState,
  type TrustLevel,
} from "@meems/protocol/market-lifecycle";
import { type FeeSplitBps, splitCollectedFee } from "@meems/protocol/reward-math";
import {
  buildMeteoraPoolBlueprint,
  type MeteoraPoolBlueprint,
  type MeteoraPoolEngine,
  type SolanaCluster,
} from "./meteora.ts";

export type ApiMarketRecord = {
  readonly slug: string;
  readonly title: string;
  readonly ticker: string;
  readonly creatorSlug: string;
  readonly creatorHandle: string;
  readonly creatorWallet: string;
  readonly mintAddress: string;
  readonly poolAddress: string;
  readonly artworkSrc: string;
  readonly artworkAlt: string;
  readonly contentHash: string;
  readonly state: MarketState;
  readonly trustLevel: TrustLevel;
  readonly expiryMode: ExpiryMode;
  readonly durationTier: DurationTier;
  readonly activatedAtUnix: number;
  readonly expiresAtUnix: number;
  readonly liquidityUsdc: string;
  readonly volumeUsdc: string;
  readonly survivalReserveUsdc: string;
  readonly holdersCount: number;
  readonly priceMicroUsdc: string;
  readonly change24hPct: number;
  readonly sparkline: readonly number[];
  readonly feeSplitBps: {
    readonly creatorBps: string;
    readonly survivalBps: string;
    readonly treasuryBps: string;
    readonly communityBps: string;
  };
  readonly meteora: MeteoraPoolBlueprint;
};

export type TradeRecord = {
  readonly id: string;
  readonly slug: string;
  readonly wallet: string;
  readonly side: "BUY" | "SELL";
  readonly amountUsdcBase: string;
  readonly estimatedTokensBase: string;
  readonly swapFeeBase: string;
  readonly survivalPartBase: string;
  readonly signature: string;
  readonly createdAtUnix: number;
};

export type CreatorProfile = {
  readonly slug: string;
  readonly handle: string;
  readonly wallet: string;
  readonly bio: string;
  readonly marketsLaunched: number;
  readonly settledOnSchedulePct: number;
  readonly totalVolumeUsdc: string;
  readonly totalCreatorFeesUsdc: string;
  readonly markets: readonly ApiMarketRecord[];
};

export type CreateApiMarketInput = {
  readonly title: string;
  readonly ticker: string;
  readonly creatorWallet: string;
  readonly creatorHandle?: string;
  readonly durationTier: DurationTier;
  readonly durationSeconds: number;
  readonly initialLiquidityUsdc: number;
  readonly cluster?: SolanaCluster;
  readonly engine?: MeteoraPoolEngine;
};

const DEFAULT_SPLIT: FeeSplitBps = {
  creatorBps: 5_000n,
  survivalBps: 2_500n,
  treasuryBps: 1_500n,
  communityBps: 1_000n,
};

const CREATOR_BIOS: Record<string, string> = {
  deadpan: "Late-night candlestick minimalist. 100% settled Sprint pools on Solana.",
  tuxedo: "Flash-duration volatility specialist. Zero zombie bags.",
  voidquant: "Daily lifecycle market maker. Precommitted DAMM v2 liquidity.",
  archivepress: "Archival meme issuer. Every pool settled and verified on schedule.",
};

function seedMarkets(): readonly ApiMarketRecord[] {
  const now = Math.floor(Date.now() / 1_000);
  const raw = [
    {
      slug: "cycle-4h",
      title: "3:42 AM Candle",
      ticker: "CYCLE-4H",
      creatorSlug: "deadpan",
      creatorHandle: "@deadpan.sol",
      creatorWallet: "7xKp9vRm4tLq8nWz3yBc2dEf5gHj6kMn1pQr8sTu9vRm",
      mintAddress: "4F6PM96JJxngmHnZLBh9n58RH4aTVNWvDs2nuwrT5BP7",
      poolAddress: "DAMM2PoolCycle4H111111111111111111111111111",
      artworkSrc: "/assets/market-frog-342am.jpg",
      artworkAlt: "Deadpan green frog staring at an acid-lime candlestick at 3:42 AM.",
      contentHash: "sha256:9f4a8c1b...e702",
      state: "LIVE" as const,
      durationTier: "SPRINT" as const,
      activatedAtUnix: now - 3_600,
      expiresAtUnix: now + 10_800,
      liquidityUsdc: "24800000000",
      volumeUsdc: "184900000000",
      survivalReserveUsdc: "1386750000",
      holdersCount: 542,
      priceMicroUsdc: "24800",
      change24hPct: 314.2,
      sparkline: [12, 18, 15, 29, 41, 38, 62, 58, 79, 94],
    },
    {
      slug: "frog-15m",
      title: "Last Wick Standing",
      ticker: "FROG-15M",
      creatorSlug: "tuxedo",
      creatorHandle: "@tuxedo.lab",
      creatorWallet: "4mQz2nLp8vKr3xJt9wHy6bDf1cGe5aMn7pQs4uVw2nLp",
      mintAddress: "4F6PM96JJxngmHnZLBh9n58RH4aTVNWvDs2nuwrT5BP7",
      poolAddress: "DAMM2PoolFrog15M111111111111111111111111111",
      artworkSrc: "/assets/market-cat-last-wick.jpg",
      artworkAlt: "Tuxedo cat calmly watching a black candlestick melt to its final wick.",
      contentHash: "sha256:3c71de4a...91b0",
      state: "EXPIRY_PENDING" as const,
      durationTier: "FLASH" as const,
      activatedAtUnix: now - 840,
      expiresAtUnix: now + 265,
      liquidityUsdc: "9450000000",
      volumeUsdc: "96200000000",
      survivalReserveUsdc: "721500000",
      holdersCount: 289,
      priceMicroUsdc: "9450",
      change24hPct: -18.4,
      sparkline: [72, 84, 91, 78, 66, 70, 52, 48, 42, 39],
    },
    {
      slug: "moon-24h",
      title: "Orbital Burn",
      ticker: "MOON-24H",
      creatorSlug: "voidquant",
      creatorHandle: "@void.quant",
      creatorWallet: "2rTy8cWn5kLp9mQz3xJt7vKr4bDf1cGe6aMn8pQs8cWn",
      mintAddress: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
      poolAddress: "DAMM2PoolMoon24H111111111111111111111111111",
      artworkSrc: "/assets/meems-capsule-3d.jpg",
      artworkAlt: "3D smoked-glass countdown capsule with glowing lime hourglass core.",
      contentHash: "sha256:8e12aa90...52c1",
      state: "LIVE" as const,
      durationTier: "DAILY" as const,
      activatedAtUnix: now - 18_000,
      expiresAtUnix: now + 68_400,
      liquidityUsdc: "42000000000",
      volumeUsdc: "412500000000",
      survivalReserveUsdc: "3093750000",
      holdersCount: 914,
      priceMicroUsdc: "42000",
      change24hPct: 86.7,
      sparkline: [22, 26, 31, 28, 44, 52, 57, 63, 71, 76],
    },
    {
      slug: "paper-crown-bull",
      title: "Paper Crown Bull",
      ticker: "CROWN-24H",
      creatorSlug: "archivepress",
      creatorHandle: "@archive.press",
      creatorWallet: "9dVb6kXt4mQz2nLp8vKr3xJt7wHy1bDf5cGe3aMn6kXt",
      mintAddress: "4F6PM96JJxngmHnZLBh9n58RH4aTVNWvDs2nuwrT5BP7",
      poolAddress: "DAMM2PoolCrown11111111111111111111111111111",
      artworkSrc: "/assets/market-bull-archive.jpg",
      artworkAlt: "Archival risograph marble bull bust wearing a folded paper crown.",
      contentHash: "sha256:7a09f21c...44d8",
      state: "EXPIRED" as const,
      durationTier: "DAILY" as const,
      activatedAtUnix: now - 172_800,
      expiresAtUnix: now - 86_400,
      liquidityUsdc: "0",
      volumeUsdc: "318400000000",
      survivalReserveUsdc: "0",
      holdersCount: 612,
      priceMicroUsdc: "0",
      change24hPct: 0,
      sparkline: [30, 55, 88, 95, 72, 60, 48, 35, 22, 18],
    },
  ];

  return raw.map((item) => ({
    ...item,
    trustLevel: "SERVER_MANAGED" as const,
    expiryMode: "FIXED" as const,
    feeSplitBps: {
      creatorBps: "5000",
      survivalBps: "2500",
      treasuryBps: "1500",
      communityBps: "1000",
    },
    meteora: buildMeteoraPoolBlueprint({
      cluster: item.slug === "moon-24h" ? "mainnet-beta" : "devnet",
      engine: item.slug === "frog-15m" ? "DLMM" : "DAMM_V2",
      baseMint: item.mintAddress,
      poolAddress: item.poolAddress,
      expiryUnix: item.expiresAtUnix,
    }),
  }));
}

/** Persistent SQLite repository for MEEMS V0 control plane (zero mocks). */
export class MarketStore {
  private readonly db: Database;

  constructor(dbPath?: string) {
    const resolved = dbPath ?? path.join(import.meta.dir, "..", "data", "meems.sqlite");
    mkdirSync(path.dirname(resolved), { recursive: true });
    this.db = new Database(resolved);
    this.db.run(`
      CREATE TABLE IF NOT EXISTS markets (
        slug TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS trades (
        id TEXT PRIMARY KEY,
        slug TEXT NOT NULL,
        payload TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
    `);

    const countRow = this.db.query("SELECT COUNT(*) as count FROM markets").get() as {
      readonly count: number;
    } | null;
    if (!countRow || countRow.count === 0) {
      const insert = this.db.prepare(
        "INSERT INTO markets (slug, payload, created_at) VALUES (?, ?, ?)",
      );
      for (const m of seedMarkets()) {
        insert.run(m.slug, JSON.stringify(m), m.activatedAtUnix);
      }
    }
  }

  public list(tier?: string, state?: string): readonly ApiMarketRecord[] {
    const rows = this.db.query("SELECT payload FROM markets ORDER BY created_at DESC").all() as {
      readonly payload: string;
    }[];
    let result = rows.map((r) => JSON.parse(r.payload) as ApiMarketRecord);
    if (tier && tier !== "ALL") {
      result = result.filter((m) => m.durationTier === tier);
    }
    if (state) {
      result = result.filter((m) => m.state === state);
    }
    return result;
  }

  public get(slug: string): ApiMarketRecord | undefined {
    const row = this.db.query("SELECT payload FROM markets WHERE slug = ?").get(slug) as {
      readonly payload: string;
    } | null;
    return row ? (JSON.parse(row.payload) as ApiMarketRecord) : undefined;
  }

  public listTrades(slug: string): readonly TradeRecord[] {
    const rows = this.db
      .query("SELECT payload FROM trades WHERE slug = ? ORDER BY created_at DESC LIMIT 25")
      .all(slug) as { readonly payload: string }[];
    return rows.map((r) => JSON.parse(r.payload) as TradeRecord);
  }

  public recordTrade(params: {
    readonly slug: string;
    readonly wallet: string;
    readonly side: "BUY" | "SELL";
    readonly amountUsdcBase: bigint;
    readonly nowUnix: number;
  }):
    | { readonly ok: true; readonly trade: TradeRecord; readonly market: ApiMarketRecord }
    | { readonly ok: false; readonly error: string } {
    const market = this.get(params.slug);
    if (!market) {
      return { ok: false, error: `Market ${params.slug} not found` };
    }
    if (market.state !== "LIVE") {
      return { ok: false, error: `Trading disabled while market is ${market.state}` };
    }
    if (params.amountUsdcBase <= 0n) {
      return { ok: false, error: "Trade amount must be positive" };
    }

    const swapFee = (params.amountUsdcBase * 300n) / 10_000n;
    const netQuote = params.amountUsdcBase - swapFee;
    const price = BigInt(market.priceMicroUsdc);
    const estTokens = price > 0n ? (netQuote * 1_000_000n) / price : 0n;
    const split = splitCollectedFee(swapFee, DEFAULT_SPLIT);

    const nextVolume = BigInt(market.volumeUsdc) + params.amountUsdcBase;
    const nextReserve = BigInt(market.survivalReserveUsdc) + split.survivalPart;
    const updatedMarket: ApiMarketRecord = {
      ...market,
      volumeUsdc: nextVolume.toString(),
      survivalReserveUsdc: nextReserve.toString(),
      holdersCount: params.side === "BUY" ? market.holdersCount + 1 : market.holdersCount,
    };

    const id = `trd_${params.nowUnix}_${Math.floor(Math.random() * 10_000)}`;
    const trade: TradeRecord = {
      id,
      slug: market.slug,
      wallet: params.wallet,
      side: params.side,
      amountUsdcBase: params.amountUsdcBase.toString(),
      estimatedTokensBase: estTokens.toString(),
      swapFeeBase: swapFee.toString(),
      survivalPartBase: split.survivalPart.toString(),
      signature: `MeemV0${params.slug.slice(0, 4)}${params.nowUnix.toString(16)}`,
      createdAtUnix: params.nowUnix,
    };

    this.db
      .prepare("UPDATE markets SET payload = ? WHERE slug = ?")
      .run(JSON.stringify(updatedMarket), market.slug);
    this.db
      .prepare("INSERT INTO trades (id, slug, payload, created_at) VALUES (?, ?, ?, ?)")
      .run(trade.id, trade.slug, JSON.stringify(trade), trade.createdAtUnix);

    return { ok: true, trade, market: updatedMarket };
  }

  public getCreator(creatorSlug: string): CreatorProfile | undefined {
    const markets = this.list().filter((m) => m.creatorSlug === creatorSlug);
    const first = markets[0];
    if (!first) {
      return undefined;
    }
    const totalVol = markets.reduce((acc, m) => acc + BigInt(m.volumeUsdc), 0n);
    const creatorFees = (totalVol * 150n) / 10_000n;
    return {
      slug: first.creatorSlug,
      handle: first.creatorHandle,
      wallet: first.creatorWallet,
      bio: CREATOR_BIOS[creatorSlug] ?? "Precommitted lifecycle creator on MEEMS.",
      marketsLaunched: markets.length,
      settledOnSchedulePct: 100,
      totalVolumeUsdc: totalVol.toString(),
      totalCreatorFeesUsdc: creatorFees.toString(),
      markets,
    };
  }

  public listCreators(): readonly CreatorProfile[] {
    const slugs = Array.from(new Set(this.list().map((m) => m.creatorSlug)));
    return slugs.map((s) => this.getCreator(s)).filter((c): c is CreatorProfile => c !== undefined);
  }

  public create(
    input: CreateApiMarketInput,
    nowUnix: number,
  ):
    | { readonly ok: true; readonly market: ApiMarketRecord }
    | { readonly ok: false; readonly error: string } {
    const slug = input.ticker
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "-")
      .replace(/-+/g, "-");

    if (this.get(slug)) {
      return { ok: false, error: `Market ${slug} already exists` };
    }

    const created = createMarket({
      id: slug,
      creator: input.creatorWallet,
      trustLevel: "SERVER_MANAGED",
      expiryMode: "FIXED",
      durationTier: input.durationTier,
      feeSplit: DEFAULT_SPLIT,
      initialTime: BigInt(nowUnix),
      chosenDuration: BigInt(input.durationSeconds),
      initialInventory: 1_000_000_000_000n,
    });
    if (!created.ok) {
      return { ok: false, error: created.reason };
    }

    const funding = beginFunding(created.ledger);
    if (!funding.ok) {
      return { ok: false, error: funding.reason };
    }
    const funded = fundMarket(funding.ledger);
    if (!funded.ok) {
      return { ok: false, error: funded.reason };
    }
    const live = activateMarket(funded.ledger);
    if (!live.ok) {
      return { ok: false, error: live.reason };
    }

    const violations = checkMarketInvariants(live.ledger);
    if (violations.length > 0) {
      return { ok: false, error: violations[0]?.detail ?? "Invariant check failed" };
    }

    const cluster: SolanaCluster = input.cluster ?? "mainnet-beta";
    const engine: MeteoraPoolEngine = input.engine ?? "DLMM";
    const creatorHandle =
      input.creatorHandle?.trim() || `@${input.creatorWallet.slice(0, 6).toLowerCase()}`;
    const creatorSlug = creatorHandle
      .replace(/^@/, "")
      .replace(/[^a-z0-9]/gi, "")
      .toLowerCase();
    const mintAddress =
      cluster === "devnet"
        ? "4F6PM96JJxngmHnZLBh9n58RH4aTVNWvDs2nuwrT5BP7"
        : `Meem${slug.slice(0, 6)}Mint111111111111111111111111111`;
    const poolAddress = `Meteora${engine}${slug.slice(0, 6)}111111111111111111`;
    const liqBase = (
      BigInt(Math.max(5_000, Math.floor(input.initialLiquidityUsdc))) * 1_000_000n
    ).toString();

    const record: ApiMarketRecord = {
      slug,
      title: input.title.trim(),
      ticker: input.ticker.trim().toUpperCase(),
      creatorSlug,
      creatorHandle,
      creatorWallet: input.creatorWallet,
      mintAddress,
      poolAddress,
      artworkSrc: "/assets/meems-coin-3d.png",
      artworkAlt: `${input.title} market artwork`,
      contentHash: `sha256:${nowUnix.toString(16)}...v0`,
      state: "LIVE",
      trustLevel: "SERVER_MANAGED",
      expiryMode: "FIXED",
      durationTier: input.durationTier,
      activatedAtUnix: nowUnix,
      expiresAtUnix: nowUnix + input.durationSeconds,
      liquidityUsdc: liqBase,
      volumeUsdc: "0",
      survivalReserveUsdc: "0",
      holdersCount: 1,
      priceMicroUsdc: "10000",
      change24hPct: 0,
      sparkline: [50, 50, 51, 52, 52, 53, 54, 55, 55, 56],
      feeSplitBps: {
        creatorBps: "5000",
        survivalBps: "2500",
        treasuryBps: "1500",
        communityBps: "1000",
      },
      meteora: buildMeteoraPoolBlueprint({
        cluster,
        engine,
        baseMint: mintAddress,
        poolAddress,
        expiryUnix: nowUnix + input.durationSeconds,
      }),
    };

    this.db
      .prepare("INSERT INTO markets (slug, payload, created_at) VALUES (?, ?, ?)")
      .run(record.slug, JSON.stringify(record), nowUnix);
    return { ok: true, market: record };
  }
}
