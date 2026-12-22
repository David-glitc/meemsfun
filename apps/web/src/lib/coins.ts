import { toSeconds } from "@/lib/format";
import type { Coin, Meem } from "@/lib/launchpad/types";
import type { ExternalCoin, ExternalVenue } from "@/lib/meteora-feed";

export type ListedVenue = "MEEMS" | ExternalVenue;

/**
 * What the wall and the coin page draw: a MEEMS API coin or a real coin from another launchpad.
 * `source` is the API record, needed to trade or restream a MEEMS coin.
 */
export type ListedCoin = Omit<Coin, "venue" | "cluster" | "poolAddress"> & {
  readonly venue: ListedVenue;
  readonly poolAddress: string | null;
  readonly liquidityUsd: number | null;
  readonly source: Coin | null;
};

export type DexPairWebsite = {
  readonly label: string;
  readonly url: string;
};

export type DexPairSocial = {
  readonly type: string;
  readonly url: string;
};

export type DexPairData = {
  readonly mint: string;
  readonly name: string;
  readonly symbol: string;
  readonly dexId: string;
  readonly priceUsd: string | null;
  readonly change5m: number | null;
  readonly change1h: number | null;
  readonly change6h: number | null;
  readonly change24h: number | null;
  readonly vol1h: number | null;
  readonly vol6h: number | null;
  readonly vol24h: number | null;
  readonly buys5m: number | null;
  readonly sells5m: number | null;
  readonly buys1h: number | null;
  readonly sells1h: number | null;
  readonly buys6h: number | null;
  readonly sells6h: number | null;
  readonly buys24h: number | null;
  readonly sells24h: number | null;
  readonly liquidityUsd: number | null;
  readonly fdvUsd: number | null;
  readonly marketCapUsd: number | null;
  /** Unix timestamp in seconds when the trading pair was created, or null. */
  readonly pairCreatedAt: number | null;
  readonly pairAddress: string;
  readonly dexUrl: string | null;
  readonly imageUrl: string | null;
  readonly headerUrl: string | null;
  readonly websites: readonly DexPairWebsite[];
  readonly socials: readonly DexPairSocial[];
};

export const VENUE_NAMES: Readonly<Record<ListedVenue, string>> = {
  MEEMS: "MEEMS",
  PUMP: "pump.fun",
  LAUNCHLAB: "LaunchLab",
  METEORA: "Meteora",
  OTHER: "another launchpad",
};

export type WallSort =
  | "HOT"
  | "NEW"
  | "ENDING"
  | "GAINERS"
  | "VOLUME"
  | "SIZE"
  | "GRADUATED"
  | "DEAD";

/** These tabs are kinds of coin, not orders: the server sends only that kind. */
export const WALL_KINDS = ["ENDING", "GRADUATED", "DEAD"] as const;
export type WallKind = (typeof WALL_KINDS)[number];
export const isWallKind = (sort: WallSort): sort is WallKind =>
  WALL_KINDS.some((kind) => kind === sort);

export const WALL_SORTS: readonly { readonly id: WallSort; readonly label: string }[] = [
  { id: "HOT", label: "Hot" },
  { id: "NEW", label: "New" },
  { id: "ENDING", label: "Ending soon" },
  { id: "GAINERS", label: "Gainers" },
  { id: "VOLUME", label: "Volume" },
  { id: "SIZE", label: "Biggest" },
  { id: "GRADUATED", label: "Graduated" },
  { id: "DEAD", label: "Dead" },
];

type Band = {
  readonly id: string;
  readonly label: string;
  readonly min?: number;
  readonly max?: number;
};

/** Bounds are US dollars, and hours for age. The first of each lets everything through. */
export const WALL_FILTERS = {
  cap: [
    { id: "", label: "Any market cap" },
    { id: "100k", label: "Under $100K", max: 100_000 },
    { id: "1m", label: "$100K to $1M", min: 100_000, max: 1_000_000 },
    { id: "big", label: "Over $1M", min: 1_000_000 },
  ],
  age: [
    { id: "", label: "Any age" },
    { id: "1h", label: "Under an hour", max: 1 },
    { id: "1d", label: "Under a day", max: 24 },
    { id: "7d", label: "Under a week", max: 168 },
  ],
  liq: [
    { id: "", label: "Any liquidity" },
    { id: "10k", label: "Over $10K", min: 10_000 },
    { id: "50k", label: "Over $50K", min: 50_000 },
    { id: "250k", label: "Over $250K", min: 250_000 },
  ],
} as const satisfies Readonly<Record<string, readonly Band[]>>;

export type WallFilter = keyof typeof WALL_FILTERS;

const within = (filter: WallFilter, id: string, value: number | null): boolean => {
  const band: Band | undefined = WALL_FILTERS[filter].find((b) => b.id === id);
  if (!band || id === "") {
    return true;
  }
  return (
    value !== null && value >= (band.min ?? 0) && value < (band.max ?? Number.POSITIVE_INFINITY)
  );
};

const SORT_BY: Readonly<Record<WallSort, (coin: ListedCoin) => number | null>> = {
  // What people are trading this hour says more about now than a whole day does.
  HOT: (c) => (c.stats?.volume1hUsd ?? 0) * 24 + (c.volume24hUsd ?? 0) / 4,
  NEW: (c) => c.createdAt,
  GAINERS: (c) => c.change24hPct,
  VOLUME: (c) => c.volume24hUsd,
  SIZE: (c) => c.marketCapUsd,
  // Soonest zero first.
  ENDING: (c) => (c.run ? -c.run.endsAt : null),
  GRADUATED: (c) => c.marketCapUsd,
  DEAD: (c) => c.run?.endsAt ?? c.createdAt,
};

const KEEP: Readonly<Record<WallSort, (coin: ListedCoin, now: number) => boolean>> = {
  HOT: () => true,
  NEW: () => true,
  GAINERS: () => true,
  VOLUME: () => true,
  SIZE: () => true,
  ENDING: (c, now) => c.alive && c.run !== null && toSeconds(c.run.endsAt) > now,
  GRADUATED: (c) => c.graduated,
  DEAD: (c, now) =>
    c.venue === "MEEMS" && (!c.alive || (c.run !== null && toSeconds(c.run.endsAt) <= now)),
};

/** Filters and orders by what the market says about a coin. A coin with no figure goes last. */
export function arrangeWall(
  coins: readonly ListedCoin[],
  sort: WallSort,
  filters: Readonly<Record<WallFilter, string>>,
  now: number,
): readonly ListedCoin[] {
  const value = SORT_BY[sort];
  const rank = (coin: ListedCoin): number => value(coin) ?? Number.NEGATIVE_INFINITY;
  return coins
    .filter(
      (c) =>
        KEEP[sort](c, now) &&
        within("cap", filters.cap, c.marketCapUsd) &&
        within("liq", filters.liq, c.liquidityUsd) &&
        within("age", filters.age, c.createdAt > 0 ? (now - c.createdAt) / 3_600 : null),
    )
    .sort((a, b) => {
      // On the front tab, what was launched here goes first.
      const ours = sort === "HOT" ? Number(b.venue === "MEEMS") - Number(a.venue === "MEEMS") : 0;
      const gap = rank(b) - rank(a);
      return ours || (Number.isNaN(gap) ? 0 : gap);
    });
}

export function fromApi(coin: Coin): ListedCoin {
  return { ...coin, liquidityUsd: coin.stats?.liquidityUsd ?? null, source: coin };
}

export function fromExternal(coin: ExternalCoin): ListedCoin {
  const mediaUrl = coin.headerUrl ?? coin.imageUrl;
  const meem: Meem = {
    kind: coin.postUrl ? "POST" : "IMAGE",
    mediaUrl,
    sourceUrl: coin.postUrl,
    authorName: null,
    authorHandle: coin.postUrl?.split("/")[3] ?? null,
    text: null,
  };
  return {
    mint: coin.mint,
    venue: coin.venue,
    name: coin.name,
    symbol: coin.symbol,
    meem,
    creator: "",
    createdAt: coin.createdAt,
    run: null,
    alive: true,
    king: null,
    tier: null,
    poolAddress: coin.pairAddress,
    graduated: false,
    creatorShareBps: 0,
    curveProgressBps: null,
    priceUsd: coin.priceUsd,
    marketCapUsd: coin.marketCapUsd,
    volume24hUsd: coin.volume24hUsd,
    change24hPct: coin.change24hPct,
    liquidityUsd: coin.liquidityUsd,
    stats: coin.stats,
    agent: null,
    source: null,
  };
}

const X_POST_URL = /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/[A-Za-z0-9_]{1,15}\/status\/\d+/;

function externalVenueOf(mint: string, dexId: string): ExternalVenue {
  if (mint.endsWith("pump")) {
    return "PUMP";
  }
  if (mint.endsWith("bonk") || dexId.startsWith("launchlab")) {
    return "LAUNCHLAB";
  }
  return dexId.startsWith("meteora") ? "METEORA" : "OTHER";
}

export function fromDexPair(pair: DexPairData): ListedCoin {
  const postMatch = pair.socials.find((s) => X_POST_URL.test(s.url))?.url ?? "";
  const postUrl = X_POST_URL.exec(postMatch)?.[0] ?? null;
  const mediaUrl = pair.headerUrl ?? pair.imageUrl;
  const meem: Meem = {
    kind: postUrl ? "POST" : "IMAGE",
    mediaUrl,
    sourceUrl: postUrl,
    authorName: null,
    authorHandle: postUrl?.split("/")[3] ?? null,
    text: null,
  };
  return {
    mint: pair.mint,
    venue: externalVenueOf(pair.mint, pair.dexId),
    name: pair.name,
    symbol: pair.symbol,
    meem,
    creator: "",
    createdAt: pair.pairCreatedAt ?? 0,
    run: null,
    alive: true,
    king: null,
    tier: null,
    poolAddress: pair.pairAddress,
    graduated: false,
    creatorShareBps: 0,
    curveProgressBps: null,
    priceUsd: pair.priceUsd,
    marketCapUsd: pair.marketCapUsd ?? pair.fdvUsd,
    volume24hUsd: pair.vol24h,
    change24hPct: pair.change24h,
    liquidityUsd: pair.liquidityUsd,
    stats: {
      change1hPct: pair.change1h,
      volume1hUsd: pair.vol1h,
      liquidityUsd: pair.liquidityUsd,
      holders: null,
      buys24h: pair.buys24h,
      sells24h: pair.sells24h,
    },
    agent: null,
    source: null,
  };
}

export function coinHref(mint: string): string {
  return `/coin?mint=${encodeURIComponent(mint)}`;
}

export function personHref(person: {
  readonly wallet: string;
  readonly handle: string | null;
}): string {
  return `/u?id=${encodeURIComponent(person.handle ?? person.wallet)}`;
}

/** Opens the trade panel on the same coin and side. The size and the signature are yours. */
export function copyHref(trade: {
  readonly mint: string;
  readonly side: "BUY" | "SELL";
  readonly signature: string;
}): string {
  return `${coinHref(trade.mint)}&side=${trade.side}&copy=${encodeURIComponent(trade.signature)}#trade`;
}

/** Only web links from other people's data are ever made clickable. */
export function safeUrl(value: string | null): string | null {
  return value && /^https:\/\//.test(value) ? value : null;
}

/** Media is either served by us or over https. */
export function safeMedia(value: string | null): string | null {
  return value && /^(https:\/\/|\/(?!\/)|blob:)/.test(value) ? value : null;
}
