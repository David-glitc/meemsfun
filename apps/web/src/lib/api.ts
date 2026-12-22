import { RUN_SECONDS, type RunTier } from "@meems/protocol/launchpad";
import { queryOptions } from "@tanstack/react-query";
import {
  type DexPairData,
  type DexPairSocial,
  type DexPairWebsite,
  fromApi,
  fromDexPair,
  fromExternal,
  type ListedCoin,
  type ListedVenue,
  safeUrl,
} from "@/lib/coins";
import type {
  AgentKey,
  AmbassadorApplication,
  Board,
  Coin,
  CoinFeed,
  Comment,
  Earnings,
  Holding,
  King,
  Meem,
  Profile,
  PublicConfig,
  RegisterLaunch,
  SignedRequest,
  Standing,
  Trade,
} from "@/lib/launchpad/types";
import { loadMarketHolders, loadMarketTrades } from "@/lib/market";
import { loadExternalCoin, loadExternalCoins } from "@/lib/meteora-feed";

const BASE = process.env["NEXT_PUBLIC_API_URL"] ?? "";

/** The route is not deployed. Pages say so instead of showing an empty result as if it were real. */
export class NotLiveError extends Error {}

type Json = Readonly<Record<string, unknown>>;

function isJson(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function request(path: string, init?: RequestInit): Promise<Json> {
  const res = await fetch(`${BASE}${path}`, init).catch(() => {
    throw new Error("MEEMS is not answering. Check your connection and try again.");
  });
  const isApi = res.headers.get("content-type")?.includes("json") ?? false;
  if (!isApi) {
    throw new NotLiveError("This part of MEEMS is not switched on yet.");
  }
  const body: unknown = await res.json();
  if (!res.ok) {
    const message = isJson(body) && typeof body["error"] === "string" ? body["error"] : null;
    throw new Error(message ?? `MEEMS answered ${res.status}. Try again.`);
  }
  if (!isJson(body)) {
    throw new Error("MEEMS sent a reply this page does not understand.");
  }
  return body;
}

function post(path: string, body: unknown): Promise<Json> {
  return request(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

/* Shape checks on the fields a page cannot draw without. */
type Guard<T> = (value: unknown) => value is T;

function shaped<T>(strings: readonly string[], numbers: readonly string[] = []): Guard<T> {
  return (value): value is T =>
    isJson(value) &&
    strings.every((k) => typeof value[k] === "string") &&
    numbers.every((k) => typeof value[k] === "number");
}

const isMeem = shaped<Meem>(["kind"]);
const isCoinShape = shaped<Coin>(["mint", "venue", "name", "symbol", "creator", "poolAddress"]);
const isCoin: Guard<Coin> = (v): v is Coin => isCoinShape(v) && isMeem(v.meem);
const isTrade = shaped<Trade>(
  ["signature", "mint", "symbol", "wallet", "side", "tokens", "lamports"],
  ["at"],
);
const isComment = shaped<Comment>(["wallet", "text"], ["id", "at"]);
const isHolding = shaped<Holding>(["mint", "symbol", "tokens", "costLamports", "realisedLamports"]);
const isKing = shaped<King>(["wallet"], ["heldSeconds", "shareBps"]);
const isProfile = shaped<Profile>(["wallet"], ["followers", "following", "coinsCreated"]);
const isStandingShape = shaped<Standing>(["realisedLamports"], ["rank", "runsSurvived"]);
const isStanding: Guard<Standing> = (v): v is Standing =>
  isStandingShape(v) && isProfile(v.profile);

function list<T>(body: Json, key: string, guard: Guard<T>): readonly T[] {
  const value = body[key];
  return Array.isArray(value) ? value.filter(guard) : [];
}

function one<T>(body: Json, key: string, guard: Guard<T>): T {
  const value = body[key];
  if (!guard(value)) {
    throw new Error("MEEMS sent a reply this page does not understand.");
  }
  return value;
}

const enc = encodeURIComponent;

/* ---------- Reads ---------- */

const CLOSED: PublicConfig = {
  cluster: "mainnet-beta",
  treasuryVault: null,
  dbcConfigs: { QUICK: null, STANDARD: null, HIGH: null },
  launchesOpen: false,
  externalTradingOpen: false,
  meemMint: null,
  hook: null,
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** Anything the Worker does not state is treated as off. */
async function fetchConfig(): Promise<PublicConfig> {
  const body = await request("/api/config");
  const configs = isJson(body["dbcConfigs"]) ? body["dbcConfigs"] : {};
  return {
    cluster: body["cluster"] === "devnet" ? "devnet" : "mainnet-beta",
    treasuryVault: text(body["treasuryVault"]),
    dbcConfigs: {
      QUICK: text(configs["QUICK"]),
      STANDARD: text(configs["STANDARD"]),
      HIGH: text(configs["HIGH"]),
    },
    launchesOpen: body["launchesOpen"] === true,
    externalTradingOpen: body["externalTradingOpen"] === true,
    meemMint: text(body["meemMint"]),
    hook: readHook(body["hook"]),
  };
}

function readHook(value: unknown): PublicConfig["hook"] {
  if (!isJson(value)) {
    return null;
  }
  const program = text(value["program"]);
  const config = text(value["config"]);
  return program && config ? { program, config } : null;
}

export const configQuery = queryOptions({
  queryKey: ["config"],
  queryFn: () =>
    fetchConfig().catch((error: unknown) => {
      if (error instanceof NotLiveError) {
        return CLOSED;
      }
      throw error;
    }),
  staleTime: 60_000,
});

export type FeedFilter = {
  readonly feed: CoinFeed;
  readonly venue: ListedVenue | "ALL";
  readonly q: string;
};

async function fetchOwnCoins(filter: FeedFilter): Promise<readonly ListedCoin[]> {
  const params = new URLSearchParams({ feed: filter.feed });
  if (filter.venue !== "ALL") {
    params.set("venue", filter.venue);
  }
  if (filter.q) {
    params.set("q", filter.q);
  }
  return list(await request(`/api/coins?${params}`), "coins", isCoin).map(fromApi);
}

/** Adds the picture, the price moves and the trade counts our own server has no source for. */
async function withMarket(coins: readonly ListedCoin[]): Promise<readonly ListedCoin[]> {
  const others = coins.filter((c) => c.venue !== "MEEMS").map((c) => c.mint);
  const found = await loadExternalCoins(others);
  return coins.map((coin) => {
    const seen = coin.venue === "MEEMS" ? undefined : found.get(coin.mint);
    if (!seen) {
      return coin;
    }
    const { meem, change24hPct, stats } = fromExternal(seen);
    return {
      ...coin,
      meem: meem.mediaUrl ? meem : coin.meem,
      change24hPct: change24hPct ?? coin.change24hPct,
      stats: {
        change1hPct: stats?.change1hPct ?? coin.stats?.change1hPct ?? null,
        volume1hUsd: coin.stats?.volume1hUsd ?? stats?.volume1hUsd ?? null,
        liquidityUsd: coin.liquidityUsd,
        holders: coin.stats?.holders ?? null,
        buys24h: stats?.buys24h ?? coin.stats?.buys24h ?? null,
        sells24h: stats?.sells24h ?? coin.stats?.sells24h ?? null,
      },
    };
  });
}

/** Only coins launched through MEEMS. Coins from other launchpads are never listed. */
async function fetchFeed(filter: FeedFilter): Promise<readonly ListedCoin[]> {
  try {
    return await withMarket(await fetchOwnCoins(filter));
  } catch (error) {
    if (error instanceof NotLiveError) {
      return [];
    }
    throw error;
  }
}

export const feedQuery = (filter: FeedFilter) =>
  queryOptions({
    queryKey: ["coins", filter],
    queryFn: () => fetchFeed(filter),
    staleTime: 15_000,
    refetchInterval: 30_000,
  });

const DEXSCREENER_TOKENS = "https://api.dexscreener.com/latest/dex/tokens";

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function nonNegInt(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null;
}

function readTxnWindow(
  txns: Json | null,
  key: string,
): { readonly buys: number | null; readonly sells: number | null } {
  const bucket = txns && isJson(txns[key]) ? txns[key] : null;
  return {
    buys: bucket ? nonNegInt(bucket["buys"]) : null,
    sells: bucket ? nonNegInt(bucket["sells"]) : null,
  };
}

function parseDexWebsites(info: Json | null): readonly DexPairWebsite[] {
  const raw = info?.["websites"];
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: DexPairWebsite[] = [];
  for (const item of raw) {
    if (!isJson(item)) {
      continue;
    }
    const url = safeUrl(text(item["url"]));
    if (!url) {
      continue;
    }
    const label = text(item["label"])?.trim() || "Website";
    out.push({ label, url });
  }
  return out;
}

function parseDexSocials(info: Json | null): readonly DexPairSocial[] {
  const raw = info?.["socials"];
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: DexPairSocial[] = [];
  for (const item of raw) {
    if (!isJson(item)) {
      continue;
    }
    const url = safeUrl(text(item["url"]));
    if (!url) {
      continue;
    }
    const type = text(item["type"])?.trim().toLowerCase() || "social";
    out.push({ type, url });
  }
  return out;
}

function parseDexPair(raw: Json, fallbackMint: string): DexPairData | null {
  if (raw["chainId"] !== "solana") {
    return null;
  }
  const pairAddress = text(raw["pairAddress"]);
  const baseToken = isJson(raw["baseToken"]) ? raw["baseToken"] : null;
  const mint = (baseToken ? text(baseToken["address"]) : null) ?? fallbackMint;
  const symbol = baseToken ? text(baseToken["symbol"])?.trim() : null;
  if (!pairAddress || !symbol) {
    return null;
  }
  const name = (baseToken ? text(baseToken["name"])?.trim() : null) || symbol;
  const dexId = text(raw["dexId"]) ?? "";
  const priceChange = isJson(raw["priceChange"]) ? raw["priceChange"] : null;
  const volume = isJson(raw["volume"]) ? raw["volume"] : null;
  const txns = isJson(raw["txns"]) ? raw["txns"] : null;
  const liquidity = isJson(raw["liquidity"]) ? raw["liquidity"] : null;
  const info = isJson(raw["info"]) ? raw["info"] : null;

  const m5 = readTxnWindow(txns, "m5");
  const h1 = readTxnWindow(txns, "h1");
  const h6 = readTxnWindow(txns, "h6");
  const h24 = readTxnWindow(txns, "h24");

  const rawCreated = finiteNumber(raw["pairCreatedAt"]);
  const pairCreatedAt =
    rawCreated !== null && rawCreated > 0
      ? Math.floor(rawCreated > 100_000_000_000 ? rawCreated / 1_000 : rawCreated)
      : null;

  return {
    mint,
    name,
    symbol,
    dexId,
    priceUsd: text(raw["priceUsd"]),
    change5m: priceChange ? finiteNumber(priceChange["m5"]) : null,
    change1h: priceChange ? finiteNumber(priceChange["h1"]) : null,
    change6h: priceChange ? finiteNumber(priceChange["h6"]) : null,
    change24h: priceChange ? finiteNumber(priceChange["h24"]) : null,
    vol1h: volume ? finiteNumber(volume["h1"]) : null,
    vol6h: volume ? finiteNumber(volume["h6"]) : null,
    vol24h: volume ? finiteNumber(volume["h24"]) : null,
    buys5m: m5.buys,
    sells5m: m5.sells,
    buys1h: h1.buys,
    sells1h: h1.sells,
    buys6h: h6.buys,
    sells6h: h6.sells,
    buys24h: h24.buys,
    sells24h: h24.sells,
    liquidityUsd: liquidity ? finiteNumber(liquidity["usd"]) : null,
    fdvUsd: finiteNumber(raw["fdv"]),
    marketCapUsd: finiteNumber(raw["marketCap"]),
    pairCreatedAt,
    pairAddress,
    dexUrl: safeUrl(text(raw["url"])),
    imageUrl: safeUrl(info ? text(info["imageUrl"]) : null),
    headerUrl: safeUrl(info ? text(info["header"]) : null),
    websites: parseDexWebsites(info),
    socials: parseDexSocials(info),
  };
}

async function fetchDexPair(mint: string): Promise<DexPairData | null> {
  const res = await fetch(`${DEXSCREENER_TOKENS}/${enc(mint)}`, {
    headers: { accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`The Solana price feed answered ${res.status}.`);
  }
  const body: unknown = await res.json();
  const rawPairs = isJson(body) && Array.isArray(body["pairs"]) ? body["pairs"] : [];
  const parsed: DexPairData[] = [];
  for (const item of rawPairs) {
    if (!isJson(item)) {
      continue;
    }
    const pair = parseDexPair(item, mint);
    if (pair) {
      parsed.push(pair);
    }
  }
  if (parsed.length === 0) {
    return null;
  }
  const exact = parsed.filter((p) => p.mint === mint);
  const candidates = exact.length > 0 ? exact : parsed;
  candidates.sort((a, b) => {
    const liqDiff = (b.liquidityUsd ?? 0) - (a.liquidityUsd ?? 0);
    if (liqDiff !== 0) {
      return liqDiff;
    }
    return (b.vol24h ?? 0) - (a.vol24h ?? 0);
  });
  return candidates[0] ?? null;
}

export const dexPairQuery = (mint: string) =>
  queryOptions({
    queryKey: ["dex-pair", mint],
    queryFn: () => fetchDexPair(mint),
    enabled: mint.length > 0,
    staleTime: 15_000,
    refetchInterval: 30_000,
  });

/** A coin launched through MEEMS, or null. Coins from other launchpads have no page here. */
async function fetchCoin(mint: string): Promise<ListedCoin | null> {
  const own = await request(`/api/coins/${enc(mint)}`)
    .then((body) => fromApi(one(body, "coin", isCoin)))
    .catch(() => null);
  if (!own || own.venue === "MEEMS") {
    return own;
  }
  // A pump.fun coin launched here: its price and picture come from the market.
  const dexPair = await fetchDexPair(mint).catch(() => null);
  if (dexPair) {
    return { ...fromDexPair(dexPair), source: own.source };
  }
  const external = await loadExternalCoin(mint).catch(() => null);
  return external ? { ...fromExternal(external), source: own.source } : own;
}

export const coinQuery = (mint: string) =>
  queryOptions({
    queryKey: ["coin", mint],
    queryFn: () => fetchCoin(mint),
    enabled: mint.length > 0,
    refetchInterval: 15_000,
  });

export const tradesQuery = (mint: string) =>
  queryOptions({
    queryKey: ["coin", mint, "trades"],
    queryFn: async () => list(await request(`/api/coins/${enc(mint)}/trades`), "trades", isTrade),
    refetchInterval: 10_000,
  });

/** Trades of a coin launched elsewhere, from the public market feed. */
export const marketTradesQuery = (pool: string) =>
  queryOptions({
    queryKey: ["market", pool, "trades"],
    queryFn: () => loadMarketTrades(pool),
    staleTime: 20_000,
    refetchInterval: 30_000,
  });

export const marketHoldersQuery = (mint: string) =>
  queryOptions({
    queryKey: ["market", mint, "holders"],
    queryFn: () => loadMarketHolders(mint),
    staleTime: 60_000,
  });

export const commentsQuery = (mint: string) =>
  queryOptions({
    queryKey: ["coin", mint, "comments"],
    queryFn: async () =>
      list(await request(`/api/coins/${enc(mint)}/comments`), "comments", isComment),
    // Chat should feel live while the page is open; it stops when the tab is hidden.
    refetchInterval: 5_000,
  });

export const holdersQuery = (mint: string) =>
  queryOptions({
    queryKey: ["coin", mint, "holders"],
    queryFn: async () => {
      const body = await request(`/api/coins/${enc(mint)}/holders`);
      const king = body["king"];
      return { king: isKing(king) ? king : null, holders: list(body, "holders", isKing) };
    },
    refetchInterval: 15_000,
  });

export const profileQuery = (id: string) =>
  queryOptions({
    queryKey: ["profile", id],
    queryFn: async () => one(await request(`/api/profiles/${enc(id)}`), "profile", isProfile),
    enabled: id.length > 0,
  });

export const holdingsQuery = (wallet: string) =>
  queryOptions({
    queryKey: ["profile", wallet, "holdings"],
    queryFn: async () =>
      list(await request(`/api/profiles/${enc(wallet)}/holdings`), "holdings", isHolding),
    enabled: wallet.length > 0,
  });

export const whitelistQuery = (wallet: string) =>
  queryOptions({
    queryKey: ["profile", wallet, "whitelist"],
    queryFn: async () =>
      (await request(`/api/profiles/${enc(wallet)}/whitelist`))["joined"] === true,
    enabled: wallet.length > 0,
  });

/** Everybody on the list, counted by the server. */
export const whitelistCountQuery = queryOptions({
  queryKey: ["whitelist", "count"],
  queryFn: async () => {
    const { count } = await request("/api/whitelist");
    return typeof count === "number" ? count : 0;
  },
  refetchInterval: 20_000,
});

export async function applyAmbassador(signed: SignedRequest<AmbassadorApplication>): Promise<void> {
  await post("/api/ambassadors", signed);
}

export async function joinWhitelist(signed: SignedRequest<Record<string, never>>): Promise<void> {
  await post("/api/whitelist", signed);
}

const isEarnings: Guard<Earnings> = (v): v is Earnings =>
  typeof v === "object" &&
  v !== null &&
  "coins" in v &&
  Array.isArray(v.coins) &&
  "pots" in v &&
  Array.isArray(v.pots);

export const earningsQuery = (wallet: string) =>
  queryOptions({
    queryKey: ["profile", wallet, "earnings"],
    queryFn: async () =>
      one(await request(`/api/profiles/${enc(wallet)}/earnings`), "earnings", isEarnings),
    enabled: wallet.length > 0,
    refetchInterval: 30_000,
  });

export const walletTradesQuery = (wallet: string) =>
  queryOptions({
    queryKey: ["profile", wallet, "trades"],
    queryFn: async () =>
      list(await request(`/api/profiles/${enc(wallet)}/trades`), "trades", isTrade),
    enabled: wallet.length > 0,
  });

export const walletCoinsQuery = (wallet: string) =>
  queryOptions({
    queryKey: ["profile", wallet, "coins"],
    queryFn: async () =>
      list(await request(`/api/profiles/${enc(wallet)}/coins`), "coins", isCoin).map(fromApi),
    enabled: wallet.length > 0,
  });

export const activityQuery = queryOptions({
  queryKey: ["activity"],
  queryFn: async () => list(await request("/api/activity"), "trades", isTrade),
  refetchInterval: 15_000,
});

export const boardQuery = (board: Board) =>
  queryOptions({
    queryKey: ["board", board],
    queryFn: async () =>
      list(await request(`/api/leaderboard?board=${board}`), "standings", isStanding),
    staleTime: 30_000,
  });

/** SOL in a wallet, read from Solana through the Worker. */
export const balanceQuery = (wallet: string) =>
  queryOptions({
    queryKey: ["balance", wallet],
    queryFn: async () => {
      const body = await post("/api/rpc", {
        jsonrpc: "2.0",
        id: 1,
        method: "getBalance",
        params: [wallet],
      });
      const value = isJson(body["result"]) ? body["result"]["value"] : null;
      if (typeof value !== "number" || !Number.isSafeInteger(value)) {
        throw new Error("Could not read this wallet's balance from Solana.");
      }
      return BigInt(value);
    },
    enabled: wallet.length > 0,
    staleTime: 20_000,
  });

/* ---------- Writes ---------- */

export async function resolveMeem(url: string): Promise<Meem> {
  return (await resolvePost(url)).meem;
}

export type PostAuthor = { readonly avatarUrl: string | null; readonly verified: boolean };

const readAuthor = (value: unknown): PostAuthor | null => {
  if (typeof value !== "object" || value === null || !("verified" in value)) {
    return null;
  }
  const avatar = "avatarUrl" in value ? value.avatarUrl : null;
  return {
    // Our own storage, or our own drawings: both same-origin, so the card's canvas stays readable.
    avatarUrl:
      typeof avatar === "string" && /^\/(api\/media|assets\/avatars)\//.test(avatar)
        ? avatar
        : null,
    verified: value.verified === true,
  };
};

/** A pasted post, and its author's picture and check mark when the site gives them. */
export async function resolvePost(
  url: string,
): Promise<{ readonly meem: Meem; readonly author: PostAuthor | null }> {
  const body = await post("/api/meem/resolve", { url });
  return { meem: one(body, "meem", isMeem), author: readAuthor(body["author"]) };
}

export async function registerLaunch(launch: RegisterLaunch): Promise<Coin> {
  return one(await post("/api/coins", launch), "coin", isCoin);
}

export async function recordRestream(signature: string): Promise<Coin> {
  return one(await post("/api/restreams", { signature }), "coin", isCoin);
}

export async function postComment(
  mint: string,
  signed: SignedRequest<{ mint: string; text: string }>,
): Promise<Comment> {
  return one(await post(`/api/coins/${enc(mint)}/comments`, signed), "comment", isComment);
}

export type ProfileEdit = {
  readonly handle: string | null;
  readonly name: string | null;
  readonly bio: string | null;
  readonly avatarUrl: string | null;
};

export type XProfile = {
  readonly handle: string;
  readonly name: string | null;
  readonly bio: string | null;
  readonly avatarUrl: string | null;
};
const isXProfile = shaped<XProfile>(["handle"], []);

/** Proves the X account behind this sign-in. The server asks the sign-in provider, not us. */
export async function proveX(token: string): Promise<XProfile> {
  return one(await post("/api/x", { token }), "x", isXProfile);
}

const isAgentKey = shaped<AgentKey>(["id", "label"], ["createdAt", "expiresAt"]);

/** A launch draft belonging to the signed-in wallet, as shown in its Drafts tab. */
export type WalletDraft = {
  readonly id: string;
  readonly agent: string;
  readonly name: string;
  readonly symbol: string;
  readonly runTier: RunTier;
  readonly createdAt: number;
  readonly expiresAt: number;
  readonly preview: string | null;
};
const isWalletDraft: Guard<WalletDraft> = (v): v is WalletDraft =>
  shaped<WalletDraft>(
    ["id", "agent", "name", "symbol", "runTier"],
    ["createdAt", "expiresAt"],
  )(v) &&
  Object.hasOwn(RUN_SECONDS, v.runTier) &&
  (v.preview === null || typeof v.preview === "string");

/** Drafts made by this wallet's agent keys. Signed with the wallet, so only it sees them. */
export async function walletDrafts(
  signed: SignedRequest<Record<string, unknown>>,
): Promise<readonly WalletDraft[]> {
  return list(await post("/api/drafts", signed), "drafts", isWalletDraft);
}

/** Makes, lists or revokes agent keys. Every call is signed by the wallet the keys belong to. */
export async function agentKeys(
  signed: SignedRequest<Record<string, unknown>>,
): Promise<{ readonly key: string | null; readonly keys: readonly AgentKey[] }> {
  const body = await post("/api/agent-keys", signed);
  const key = typeof body["key"] === "string" ? body["key"] : null;
  return { key, keys: list(body, "keys", isAgentKey) };
}

export async function saveProfile(signed: SignedRequest<ProfileEdit>): Promise<Profile> {
  return one(await post("/api/profiles", signed), "profile", isProfile);
}

export async function setFollow(
  action: "follow" | "unfollow",
  signed: SignedRequest<{ target: string }>,
): Promise<boolean> {
  return (await post(`/api/follows?action=${action}`, signed))["following"] === true;
}

function uri(body: Json, key: string): string {
  const value = body[key];
  if (typeof value !== "string") {
    throw new Error("MEEMS sent a reply this page does not understand.");
  }
  return value;
}

/** Raw bytes; the signed request travels in headers (confirm names with the Worker). */
export async function uploadMedia(
  file: Blob,
  signed: SignedRequest<{ type: string; size: number }>,
): Promise<string> {
  const body = await request("/api/media", {
    method: "POST",
    headers: {
      "content-type": file.type,
      "x-meems-wallet": signed.wallet,
      "x-meems-issued-at": String(signed.issuedAt),
      "x-meems-nonce": signed.nonce,
      "x-meems-signature": signed.signature,
      "x-meems-payload": JSON.stringify(signed.payload),
    },
    body: file,
  });
  return uri(body, "url");
}

export type AgentDraft = {
  readonly agent: string;
  readonly name: string;
  readonly symbol: string;
  readonly runTier: RunTier;
  readonly meem: Meem;
  readonly for?: string | null;
};
const isAgentDraft: Guard<AgentDraft> = (v): v is AgentDraft =>
  shaped<AgentDraft>(["agent", "name", "symbol", "runTier"], [])(v) && isJson(v.meem);

/** A launch an agent filled in, waiting for somebody to check and sign it. */
export const draftQuery = (id: string) =>
  queryOptions({
    queryKey: ["draft", id],
    queryFn: async () => one(await request(`/api/drafts/${enc(id)}`), "draft", isAgentDraft),
    enabled: id.length > 0,
    staleTime: Number.POSITIVE_INFINITY,
    retry: 1,
  });

export async function createMetadata(input: {
  readonly name: string;
  readonly symbol: string;
  readonly meem: Meem;
  readonly runTier: RunTier;
  readonly creatorShareBps: number;
  readonly draft?: string;
  readonly website?: string;
  readonly twitter?: string;
  readonly telegram?: string;
}): Promise<string> {
  return uri(await post("/api/metadata", input), "uri");
}
