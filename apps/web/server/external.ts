/**
 * Live coins launched on Meteora, elsewhere than here, from Meteora's public index. Ones still on
 * their curve are read by the browser (src/lib/market.ts), because that source turns Workers away.
 * Unknown values stay null, never estimated.
 */
import type { Coin, Venue } from "../src/lib/launchpad/types.ts";
import { isMeemcoin, loadExternalCoin } from "../src/lib/meteora-feed.ts";
import { isAddress, isRecord } from "./http.ts";
import type { Fetch } from "./rpc.ts";

const METEORA = "https://damm-v2.datapi.meteora.ag";
const MIN_LIQUIDITY_USD = 1_000;

const finite = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const label = (value: unknown, max: number): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, max) : null;

function base(venue: Venue, mint: string, name: string, symbol: string): Omit<Coin, "poolAddress"> {
  return {
    mint,
    cluster: "mainnet-beta",
    venue,
    name,
    symbol,
    meem: {
      kind: "IMAGE",
      mediaUrl: null,
      sourceUrl: null,
      authorName: null,
      authorHandle: null,
      text: null,
    },
    creator: "",
    createdAt: 0,
    run: null,
    alive: true,
    king: null,
    tier: null,
    creatorShareBps: 0,
    graduated: false,
    curveProgressBps: null,
    priceUsd: null,
    marketCapUsd: null,
    volume24hUsd: null,
    change24hPct: null,
    stats: null,
    agent: null,
  };
}

/** Plain decimals, because a price is shown and compared as text. */
const priceText = (value: number | null): string | null =>
  value === null || value <= 0 ? null : value.toFixed(18).replace(/\.?0+$/, "");

/** A pool that has left its launch curve, from Meteora's own index. */
export function poolCoin(row: unknown): Coin | null {
  if (!isRecord(row) || row["is_blacklisted"] === true || !label(row["launchpad"], 40)) {
    return null;
  }
  const token = isRecord(row["token_x"]) ? row["token_x"] : {};
  const symbol = label(token["symbol"], 20);
  const { address: mint } = token;
  if (!isAddress(mint) || !isAddress(row["address"]) || !symbol || !isMeemcoin(symbol)) {
    return null;
  }
  const volume = isRecord(row["volume"]) ? row["volume"] : {};
  const lifetime = isRecord(row["cumulative_metrics"]) ? row["cumulative_metrics"] : {};
  return {
    ...base("METEORA", mint, label(token["name"], 64) ?? symbol, symbol),
    createdAt: Math.floor((finite(row["created_at"]) ?? 0) / 1_000),
    poolAddress: row["address"],
    graduated: true,
    priceUsd: priceText(finite(token["price"])),
    marketCapUsd: finite(token["market_cap"]),
    volume24hUsd: finite(volume["24h"]),
    stats: {
      change1hPct: null,
      volume1hUsd: finite(volume["1h"]),
      liquidityUsd: finite(row["tvl"]),
      holders: finite(token["holders"]),
      buys24h: null,
      sells24h: null,
      feesUsd: finite(lifetime["fees"]),
    },
  };
}

async function read(fetcher: Fetch, url: string): Promise<unknown> {
  const reply = await fetcher(url, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!reply.ok) {
    await reply.body?.cancel();
    throw new Error(`Price source answered ${reply.status}`);
  }
  return reply.json();
}

/** Keeps the busiest pool of each coin. */
function busiest(coins: readonly (Coin | null)[]): Coin[] {
  const best = new Map<string, Coin>();
  for (const coin of coins) {
    const known = coin && best.get(coin.mint);
    if (coin && (!known || (coin.volume24hUsd ?? 0) > (known.volume24hUsd ?? 0))) {
      best.set(coin.mint, coin);
    }
  }
  return [...best.values()];
}

const rowsIn = (body: unknown, key: string): readonly unknown[] =>
  isRecord(body) && Array.isArray(body[key]) ? body[key] : [];

// A pool somebody emptied still shows yesterday's volume. Nobody can trade it, so leave it out.
const tradable = (coins: readonly (Coin | null)[]): Coin[] =>
  busiest(coins).filter((c) => (c.stats?.liquidityUsd ?? 0) >= MIN_LIQUIDITY_USD);

/** Coins that have left their launch curve. */
export async function loadPools(fetcher: Fetch): Promise<Coin[]> {
  const url = `${METEORA}/pools?page=1&page_size=100&sort_by=volume_24h:desc`;
  return tradable(rowsIn(await read(fetcher, url), "data").map(poolCoin));
}

/** One coin by mint, or an empty list when it has no Meteora pool. */
export async function loadCoin(fetcher: Fetch, mint: string): Promise<Coin[]> {
  const coin = await loadExternalCoin(mint, fetcher);
  if (coin?.venue !== "METEORA") {
    return [];
  }
  const plain = base("METEORA", coin.mint, coin.name.slice(0, 64), coin.symbol.slice(0, 20));
  return [
    {
      ...plain,
      meem: { ...plain.meem, mediaUrl: coin.imageUrl, sourceUrl: coin.postUrl },
      createdAt: coin.createdAt,
      poolAddress: coin.pairAddress,
      priceUsd: coin.priceUsd,
      marketCapUsd: coin.marketCapUsd,
      volume24hUsd: coin.volume24hUsd,
      change24hPct: coin.change24hPct,
      stats: coin.stats,
    },
  ];
}

/** Micro-USD per SOL from Jupiter's price API. */
export async function loadSolPrice(fetcher: Fetch, apiKey: string | undefined): Promise<number> {
  const wsol = "So11111111111111111111111111111111111111112";
  const reply = await fetcher(`https://api.jup.ag/price/v3?ids=${wsol}`, {
    headers: apiKey ? { "x-api-key": apiKey } : {},
    signal: AbortSignal.timeout(2_000),
  });
  const body: unknown = reply.ok ? await reply.json() : null;
  const entry = isRecord(body) ? body[wsol] : null;
  const usd = isRecord(entry) ? finite(entry["usdPrice"]) : null;
  if (usd === null || usd <= 0) {
    throw new Error("No SOL price");
  }
  return Math.round(usd * 1_000_000);
}
