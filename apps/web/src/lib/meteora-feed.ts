/**
 * Real Solana coins from other launchpads, read from DexScreener's public API. Shared by the
 * browser and the Worker. Browsers call it directly because DexScreener rate-limits (429) the
 * addresses Workers share, and allows any web origin. Nothing here is modelled: a figure the feed
 * does not send is null.
 */
import type { CoinStats } from "./launchpad/types.ts";

const DEXSCREENER = "https://api.dexscreener.com";

export type ExternalVenue = "PUMP" | "LAUNCHLAB" | "METEORA" | "OTHER";

export type ExternalCoin = {
  readonly mint: string;
  readonly pairAddress: string;
  readonly venue: ExternalVenue;
  readonly name: string;
  readonly symbol: string;
  readonly imageUrl: string | null;
  /** Wide artwork the project uploaded, about 3:1. */
  readonly headerUrl: string | null;
  /** The X post the coin points at, when it points at one. */
  readonly postUrl: string | null;
  readonly priceUsd: string | null;
  readonly change24hPct: number | null;
  readonly volume24hUsd: number | null;
  readonly liquidityUsd: number | null;
  readonly marketCapUsd: number | null;
  readonly createdAt: number;
  readonly stats: CoinStats;
};

/** Used by the Worker's quote and launch checks. */
type DexPair = {
  readonly chainId?: string;
  readonly dexId?: string;
  readonly pairAddress?: string;
  readonly baseToken?: {
    readonly address?: string;
    readonly name?: string;
    readonly symbol?: string;
  };
  readonly priceUsd?: string;
  readonly volume?: { readonly h1?: number; readonly h24?: number };
  readonly txns?: { readonly h24?: { readonly buys?: number; readonly sells?: number } };
  readonly priceChange?: { readonly h1?: number; readonly h24?: number };
  readonly liquidity?: { readonly usd?: number };
  readonly fdv?: number;
  readonly marketCap?: number;
  readonly pairCreatedAt?: number;
  readonly info?: {
    readonly imageUrl?: string;
    readonly header?: string;
    readonly socials?: readonly { readonly type?: string; readonly url?: string }[];
  };
};

const NON_MEME_SYMBOLS = new Set(
  (
    "SOL WSOL USDC USDT PYUSD USDS USDG USDE SUSDE EURC DAI FDUSD WBTC CBBTC ZBTC TBTC BTC WETH " +
    "ETH JLP INF JUP RAY ORCA MET DRIFT KMNO HNT RENDER RNDR PYTH W JTO LINK AAVE UNI XAUT PAXG " +
    "CLOUD PUMP PAD"
  ).split(" "),
);

export function isMeemcoin(symbol: string): boolean {
  const plain = symbol.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return (
    plain.length > 0 &&
    !NON_MEME_SYMBOLS.has(plain) &&
    !plain.startsWith("USD") &&
    !plain.endsWith("USD") &&
    !plain.endsWith("SOL")
  );
}

/**
 * pump.fun and LaunchLab's largest platform grind a fixed ending into every mint they create, so
 * a coin of theirs that also has a Meteora pool still isn't a Meteora launch.
 */
function venueOf(mint: string, dexId: string): ExternalVenue {
  if (mint.endsWith("pump")) {
    return "PUMP";
  }
  if (mint.endsWith("bonk") || dexId.startsWith("launchlab")) {
    return "LAUNCHLAB";
  }
  return dexId.startsWith("meteora") ? "METEORA" : "OTHER";
}

function httpsUrl(value: string | undefined): string | null {
  return value?.startsWith("https://") ? value : null;
}

const POST_URL = /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/[A-Za-z0-9_]{1,15}\/status\/\d+/;

function finite(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function toCoin(pair: DexPair): ExternalCoin | null {
  const mint = pair.baseToken?.address;
  const symbol = pair.baseToken?.symbol?.trim();
  if (!pair.pairAddress || !mint || !symbol || pair.chainId !== "solana") {
    return null;
  }
  const post = pair.info?.socials?.find((s) => POST_URL.test(s.url ?? ""))?.url;
  return {
    mint,
    pairAddress: pair.pairAddress,
    venue: venueOf(mint, pair.dexId ?? ""),
    name: pair.baseToken?.name?.trim() || symbol,
    symbol,
    imageUrl: httpsUrl(pair.info?.imageUrl),
    headerUrl: httpsUrl(pair.info?.header),
    postUrl: POST_URL.exec(post ?? "")?.[0] ?? null,
    priceUsd: pair.priceUsd ?? null,
    change24hPct: finite(pair.priceChange?.h24),
    volume24hUsd: finite(pair.volume?.h24),
    liquidityUsd: finite(pair.liquidity?.usd),
    marketCapUsd: finite(pair.marketCap ?? pair.fdv),
    createdAt: Math.floor((pair.pairCreatedAt ?? 0) / 1_000),
    stats: {
      change1hPct: finite(pair.priceChange?.h1),
      volume1hUsd: finite(pair.volume?.h1),
      liquidityUsd: finite(pair.liquidity?.usd),
      holders: null,
      buys24h: finite(pair.txns?.h24?.buys),
      sells24h: finite(pair.txns?.h24?.sells),
    },
  };
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null;
}

function isDexPair(value: unknown): value is DexPair {
  return isRecord(value) && typeof value["pairAddress"] === "string";
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

async function getJson(path: string, fetcher: Fetcher): Promise<unknown> {
  const res = await fetcher(`${DEXSCREENER}${path}`, { headers: { accept: "application/json" } });
  if (!res.ok) {
    throw new Error(`The Solana price feed answered ${res.status}.`);
  }
  return res.json();
}

async function fetchPairs(
  path: string,
  fetcher: Fetcher = (url, init) => fetch(url, init),
): Promise<readonly DexPair[]> {
  const json = await getJson(path, fetcher);
  const pairs = isRecord(json) && "pairs" in json ? json["pairs"] : json;
  return Array.isArray(pairs) ? pairs.filter(isDexPair) : [];
}

/** One entry per coin: its busiest pair. */
function bestPairs(pairs: readonly DexPair[], minLiquidityUsd: number): readonly ExternalCoin[] {
  const byMint = new Map<string, ExternalCoin>();
  for (const pair of pairs) {
    const coin = toCoin(pair);
    if (!coin || !isMeemcoin(coin.symbol) || (coin.liquidityUsd ?? 0) < minLiquidityUsd) {
      continue;
    }
    const known = byMint.get(coin.mint);
    if (!known || (coin.volume24hUsd ?? 0) > (known.volume24hUsd ?? 0)) {
      byMint.set(coin.mint, coin);
    }
  }
  return [...byMint.values()];
}

/** Looks coins up by mint, thirty to a request. A batch that fails is just missing. */
export async function loadExternalCoins(
  mints: readonly string[],
): Promise<ReadonlyMap<string, ExternalCoin>> {
  const batches = Array.from({ length: Math.ceil(mints.length / 30) }, (_, n) =>
    fetchPairs(`/tokens/v1/solana/${mints.slice(n * 30, n * 30 + 30).join(",")}`),
  );
  const results = await Promise.allSettled(batches);
  const pairs = results.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
  return new Map(bestPairs(pairs, 0).map((c) => [c.mint, c]));
}

export async function searchExternalCoins(query: string): Promise<readonly ExternalCoin[]> {
  const pairs = await fetchPairs(`/latest/dex/search?q=${encodeURIComponent(query)}`);
  const coins = bestPairs(pairs, 1_000).filter((c) => c.venue === "METEORA");
  return [...coins].sort((a, b) => (b.volume24hUsd ?? 0) - (a.volume24hUsd ?? 0)).slice(0, 24);
}

export async function loadExternalCoin(
  mint: string,
  fetcher?: Fetcher,
): Promise<ExternalCoin | null> {
  const pairs = await fetchPairs(`/tokens/v1/solana/${encodeURIComponent(mint)}`, fetcher);
  const coins = pairs.map(toCoin).filter((c) => c !== null);
  return coins.sort((a, b) => (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0))[0] ?? null;
}
