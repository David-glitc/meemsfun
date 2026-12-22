import { cors } from "@elysiajs/cors";
import { splitCollectedFee } from "@meems/protocol/reward-math";
import { Elysia, t } from "elysia";
import { fetchSolanaSlot, METEORA_PROGRAMS, SOLANA_QUOTE_MINTS } from "./meteora.ts";
import { MarketStore } from "./store.ts";

const FEE_RATE_BPS = 300n;
const store = new MarketStore();

/**
 * MEEMS V0 Persistent Control Plane API (ElysiaJS on Bun + bun:sqlite + Meteora DLMM/DAMM v2).
 * Trust level: SERVER_MANAGED. All financial math executes via @meems/protocol integer bigint.
 */
export const app = new Elysia()
  .use(cors())
  .get("/health", () => ({
    ok: true,
    service: "meems-api",
    storage: "sqlite",
    trustLevel: "SERVER_MANAGED",
    marketsCount: store.list().length,
    meteoraPrograms: METEORA_PROGRAMS,
  }))
  .get("/meteora/config", async () => {
    const [devnet, mainnet] = await Promise.all([
      fetchSolanaSlot("devnet"),
      fetchSolanaSlot("mainnet-beta"),
    ]);
    return {
      programs: METEORA_PROGRAMS,
      quoteMints: SOLANA_QUOTE_MINTS,
      clusters: { devnet, mainnet },
    };
  })
  .get("/markets", ({ query }) => ({
    trustLevel: "SERVER_MANAGED",
    markets: store.list(query["tier"], query["state"]),
  }))
  .get("/markets/:slug", ({ params, set }) => {
    const market = store.get(params.slug);
    if (!market) {
      set.status = 404;
      return { error: `Market ${params.slug} not found` };
    }
    return {
      market,
      recentTrades: store.listTrades(params.slug),
      creator: store.getCreator(market.creatorSlug),
    };
  })
  .get("/creators", () => ({
    creators: store.listCreators(),
  }))
  .get("/creators/:handle", ({ params, set }) => {
    const creator = store.getCreator(params.handle.toLowerCase());
    if (!creator) {
      set.status = 404;
      return { error: `Creator ${params.handle} not found` };
    }
    return { creator };
  })
  .post(
    "/markets/:slug/quote",
    ({ params, body, set }) => {
      const market = store.get(params.slug);
      if (!market) {
        set.status = 404;
        return { error: `Market ${params.slug} not found` };
      }
      if (market.state !== "LIVE") {
        set.status = 409;
        return { error: `Trading disabled while market is ${market.state}` };
      }

      const amountUsdc = BigInt(body.amountUsdcBase);
      if (amountUsdc <= 0n) {
        set.status = 400;
        return { error: "amountUsdcBase must be positive" };
      }

      const swapFee = (amountUsdc * FEE_RATE_BPS) / 10_000n;
      const netQuote = amountUsdc - swapFee;
      const price = BigInt(market.priceMicroUsdc);
      const estimatedTokens = price > 0n ? (netQuote * 1_000_000n) / price : 0n;
      const split = splitCollectedFee(swapFee, {
        creatorBps: BigInt(market.feeSplitBps.creatorBps),
        survivalBps: BigInt(market.feeSplitBps.survivalBps),
        treasuryBps: BigInt(market.feeSplitBps.treasuryBps),
        communityBps: BigInt(market.feeSplitBps.communityBps),
      });

      return {
        slug: market.slug,
        side: body.side,
        amountUsdcBase: amountUsdc.toString(),
        swapFeeBase: swapFee.toString(),
        estimatedTokensBase: estimatedTokens.toString(),
        survivalContributionBase: split.survivalPart.toString(),
        creatorContributionBase: split.creatorPart.toString(),
        treasuryContributionBase: split.treasuryPart.toString(),
        communityContributionBase: split.communityPart.toString(),
      };
    },
    {
      body: t.Object({
        side: t.Union([t.Literal("BUY"), t.Literal("SELL")]),
        amountUsdcBase: t.String({ pattern: "^[0-9]+$" }),
      }),
    },
  )
  .post(
    "/markets/:slug/trade",
    ({ params, body, set }) => {
      const res = store.recordTrade({
        slug: params.slug,
        wallet: body.wallet,
        side: body.side,
        amountUsdcBase: BigInt(body.amountUsdcBase),
        nowUnix: Math.floor(Date.now() / 1_000),
      });
      if (!res.ok) {
        set.status = 400;
        return { error: res.error };
      }
      set.status = 201;
      return { trade: res.trade, market: res.market };
    },
    {
      body: t.Object({
        wallet: t.String({ minLength: 4, maxLength: 64 }),
        side: t.Union([t.Literal("BUY"), t.Literal("SELL")]),
        amountUsdcBase: t.String({ pattern: "^[0-9]+$" }),
      }),
    },
  )
  .post(
    "/markets",
    ({ body, set }) => {
      const res = store.create(body, Math.floor(Date.now() / 1_000));
      if (!res.ok) {
        set.status = 400;
        return { error: res.error };
      }
      set.status = 201;
      return { market: res.market };
    },
    {
      body: t.Object({
        title: t.String({ minLength: 2, maxLength: 64 }),
        ticker: t.String({ minLength: 2, maxLength: 16 }),
        creatorWallet: t.String({ minLength: 6, maxLength: 64 }),
        creatorHandle: t.Optional(t.String({ minLength: 2, maxLength: 32 })),
        durationTier: t.Union([
          t.Literal("FLASH"),
          t.Literal("SPRINT"),
          t.Literal("DAILY"),
          t.Literal("WEEKLY"),
          t.Literal("SEASONAL"),
        ]),
        durationSeconds: t.Number({ minimum: 600 }),
        initialLiquidityUsdc: t.Number({ minimum: 5000 }),
        cluster: t.Optional(t.Union([t.Literal("devnet"), t.Literal("mainnet-beta")])),
        engine: t.Optional(t.Union([t.Literal("DLMM"), t.Literal("DAMM_V2")])),
      }),
    },
  );

const port = Number(process.env["PORT"] ?? 4000);
app.listen(port);
