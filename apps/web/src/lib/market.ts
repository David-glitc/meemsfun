/**
 * Who is trading a coin launched elsewhere, and how it is spread out. Read straight from
 * GeckoTerminal in the browser: it allows any site, and turns away the addresses Workers share.
 * A figure it does not send is null.
 */
import type { ExternalCoin } from "@/lib/meteora-feed";
import { isMeemcoin } from "@/lib/meteora-feed";

const GECKO = "https://api.geckoterminal.com/api/v2/networks/solana";

type Json = Readonly<Record<string, unknown>>;

export type MarketTrade = {
  readonly signature: string;
  readonly wallet: string;
  readonly side: "BUY" | "SELL";
  readonly usd: number;
  readonly at: number;
};

export type MarketHolders = {
  readonly count: number | null;
  /** Share of the supply each group of wallets has, biggest first. Adds up to about 100. */
  readonly groups: readonly { readonly label: string; readonly pct: number }[];
  readonly makerPct: number | null;
};

const isJson = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const part = (value: unknown, key: string): Json =>
  isJson(value) && isJson(value[key]) ? value[key] : {};

const rows = (value: unknown, key: string): readonly Json[] =>
  isJson(value) && Array.isArray(value[key]) ? value[key].filter(isJson) : [];

function figure(value: unknown): number | null {
  const parsed = typeof value === "string" && value !== "" ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
}

const word = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

const seconds = (value: unknown): number => Math.floor((Date.parse(String(value)) || 0) / 1_000);

async function read(path: string): Promise<unknown> {
  const reply = await fetch(`${GECKO}${path}`, { headers: { accept: "application/json" } });
  if (!reply.ok) {
    throw new Error(
      reply.status === 429
        ? "Too many lookups just now. Try again in a minute."
        : `The market feed answered ${reply.status}.`,
    );
  }
  return reply.json();
}

export function parseTrades(body: unknown): readonly MarketTrade[] {
  return rows(body, "data").flatMap((row) => {
    const trade = part(row, "attributes");
    const signature = word(trade["tx_hash"]);
    const wallet = word(trade["tx_from_address"]);
    const usd = figure(trade["volume_in_usd"]);
    const { kind } = trade;
    return signature && wallet && usd !== null && (kind === "buy" || kind === "sell")
      ? [
          {
            signature,
            wallet,
            usd,
            side: kind === "buy" ? "BUY" : "SELL",
            at: seconds(trade["block_timestamp"]),
          } as const,
        ]
      : [];
  });
}

export function parseHolders(body: unknown): MarketHolders {
  const token = part(part(body, "data"), "attributes");
  const holders = part(token, "holders");
  const spread = part(holders, "distribution_percentage");
  const groups = [
    { label: "Top 10", pct: figure(spread["top_10"]) },
    { label: "Next 10", pct: figure(spread["11_20"]) },
    { label: "Next 20", pct: figure(spread["21_40"]) },
    { label: "Everyone else", pct: figure(spread["rest"]) },
  ];
  return {
    count: figure(holders["count"]),
    groups: groups.flatMap(({ label, pct }) => (pct === null ? [] : [{ label, pct }])),
    makerPct: figure(token["developer_holding_percentage"]),
  };
}

/** Coins still on their launch curve, the busiest first. */
export function parseCurves(body: unknown): readonly ExternalCoin[] {
  const tokens = new Map(
    rows(body, "included").map((t) => [String(t["id"]), part(t, "attributes")] as const),
  );
  return rows(body, "data").flatMap((row) => {
    const pool = part(row, "attributes");
    const link = part(part(part(row, "relationships"), "base_token"), "data");
    const token = tokens.get(String(link["id"])) ?? {};
    const [mint, pairAddress] = [word(token["address"]), word(pool["address"])];
    const symbol = word(token["symbol"])?.slice(0, 20);
    if (!mint || !pairAddress || !symbol || !isMeemcoin(symbol)) {
      return [];
    }
    const [change, volume] = [part(pool, "price_change_percentage"), part(pool, "volume_usd")];
    const day = part(part(pool, "transactions"), "h24");
    const image = word(token["image_url"]);
    const liquidityUsd = figure(pool["reserve_in_usd"]);
    return [
      {
        mint,
        pairAddress,
        venue: "METEORA",
        name: word(token["name"])?.slice(0, 64) ?? symbol,
        symbol,
        imageUrl: image?.startsWith("https://") ? image : null,
        headerUrl: null,
        postUrl: null,
        priceUsd: word(pool["base_token_price_usd"]),
        change24hPct: figure(change["h24"]),
        volume24hUsd: figure(volume["h24"]),
        liquidityUsd,
        marketCapUsd: figure(pool["market_cap_usd"]) ?? figure(pool["fdv_usd"]),
        createdAt: seconds(pool["pool_created_at"]),
        stats: {
          change1hPct: figure(change["h1"]),
          volume1hUsd: figure(volume["h1"]),
          liquidityUsd,
          holders: null,
          buys24h: figure(day["buys"]),
          sells24h: figure(day["sells"]),
        },
      } as const,
    ];
  });
}

export const loadMarketTrades = async (pool: string): Promise<readonly MarketTrade[]> =>
  parseTrades(await read(`/pools/${encodeURIComponent(pool)}/trades`));

export const loadMarketHolders = async (mint: string): Promise<MarketHolders> =>
  parseHolders(await read(`/tokens/${encodeURIComponent(mint)}/info`));

export const loadCurves = async (_query?: string): Promise<readonly ExternalCoin[]> =>
  parseCurves(await read("/dexes/meteora-dbc/pools?sort=h24_volume_usd_desc&include=base_token"));
