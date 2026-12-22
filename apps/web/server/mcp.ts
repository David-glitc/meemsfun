/**
 * Model Context Protocol (MCP, JSON-RPC 2.0) server handler for MEEMS.
 * Exposes read-only market discovery, integer protocol math, origin classification,
 * launch simulation, and launches an agent prepares for a person to sign. Never holds a key,
 * exposes a secret or sends a transaction.
 */
import {
  BUY_FEE_BPS,
  COLLECTED_SPLIT,
  CURVE_FEE_BPS,
  CURVE_PROTOCOL_BPS,
  EXTERNAL_SWAP_FEE_BPS,
  GRADUATION_LAMPORTS,
  LAMPORTS_PER_SOL,
  LAUNCH_TIER,
  QUALIFYING_LAMPORTS,
  RUN_SECONDS,
  type RunTier,
  restreamPrice,
  splitRestream,
  splitTrade,
} from "@meems/protocol/launchpad";
import type { Board, Coin, CoinFeed, Meem } from "../src/lib/launchpad/types.ts";
import { num, type Row, str } from "./db.ts";
import { type Config, publicConfig } from "./env.ts";
import { httpsUrl, isAddress, isRecord, type Json, readBytes, sha256Hex, text } from "./http.ts";
import { xPostUrl } from "./meem.ts";
import { DRAFT_SECONDS, type Store } from "./store.ts";

export const MCP_SERVER_NAME = "meems";
export const MCP_SERVER_VERSION = "1.0.0";
export const MCP_PROTOCOL_VERSION = "2024-11-05";
export const MCP_ENDPOINT = "/api/mcp";

const MAX_MCP_BODY_BYTES = 32_768;

const MCP_CORS_HEADERS: Readonly<Record<string, string>> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  // Keys travel in Authorization only, never in a URL. No cookies are read, so * is safe here.
  "access-control-allow-headers": "content-type, accept, mcp-session-id, authorization",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

const FEEDS: readonly CoinFeed[] = ["NEW", "HOT", "ENDING", "GRADUATED", "DEAD"];

export type OriginPlatform =
  | "x"
  | "tiktok"
  | "instagram"
  | "reddit"
  | "youtube"
  | "facebook"
  | "threads"
  | "bluesky"
  | "farcaster"
  | "telegram"
  | "other"
  | "upload";

export type McpContext = {
  /** The person whose agent key came with the request, or null for a guest. */
  readonly agent: { readonly wallet: string; readonly label: string } | null;
  readonly store: Store;
  readonly config: Config;
  readonly now: () => number;
  readonly findCoin: (mint: string) => Promise<Coin>;
  readonly ownCoins: (rows: readonly Row[]) => Promise<Coin[]>;
  readonly origin: string;
  /** Reads a public post or picture into a meem, the same way the launch form does. */
  readonly readMeem: (url: string) => Promise<Meem>;
  /** Queues a push notice for the draft owner's browsers; does nothing when they have none. */
  readonly draftReady: (draft: {
    readonly id: string;
    readonly wallet: string;
    readonly agent: string;
    readonly symbol: string;
  }) => void;
};

type JsonRpcId = string | number | null;

type McpToolDefinition = {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: {
    readonly type: "object";
    readonly properties: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
    readonly required?: readonly string[];
    readonly additionalProperties: false;
  };
};

type McpResourceDefinition = {
  readonly uri: string;
  readonly name: string;
  readonly description: string;
  readonly mimeType: string;
};

class ToolValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolValidationError";
  }
}

const RUN_TIER_NAMES = Object.keys(RUN_SECONDS) as readonly RunTier[];

const TOOL_DEFINITIONS: readonly McpToolDefinition[] = [
  {
    name: "whoami",
    description:
      "Who this agent key acts for: their profile, holdings and what the key may do. Needs an agent key from meems.fun/agents in the Authorization header.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_meemcoins",
    description: "List MEEMS launchpad coins filtered by feed and optional search query.",
    inputSchema: {
      type: "object",
      properties: {
        feed: {
          type: "string",
          enum: [...FEEDS],
          description: "Feed ordering: NEW, HOT, ENDING, GRADUATED, or DEAD (default HOT).",
        },
        q: {
          type: "string",
          maxLength: 44,
          description: "Optional case-insensitive filter matching name, symbol, or exact mint.",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 100,
          description: "Maximum number of coins to return (default 20).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_meemcoin",
    description: "Fetch a single MEEMS coin by Solana mint address along with current run king.",
    inputSchema: {
      type: "object",
      properties: {
        mint: {
          type: "string",
          description: "Base58 Solana mint address.",
        },
      },
      required: ["mint"],
      additionalProperties: false,
    },
  },
  {
    name: "get_leaderboard",
    description: "Fetch the MEEMS leaderboard standings for kings or survivors.",
    inputSchema: {
      type: "object",
      properties: {
        kind: {
          type: "string",
          enum: ["kings", "survivors"],
          description: 'Leaderboard kind: "kings" or "survivors" (default "survivors").',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_profile",
    description: "Fetch a MEEMS user profile and current token holdings by wallet or handle.",
    inputSchema: {
      type: "object",
      properties: {
        wallet: {
          type: "string",
          description: "Base58 Solana wallet address or MEEMS handle.",
        },
      },
      required: ["wallet"],
      additionalProperties: false,
    },
  },
  {
    name: "quote_trade",
    description:
      "Compute the exact integer lamport fee breakdown for a trade of a MEEMS coin made in MEEMS. Buys pay the MEEMS fee and the exchange fee; sells pay only the exchange fee.",
    inputSchema: {
      type: "object",
      properties: {
        lamports: {
          oneOf: [
            { type: "string", pattern: "^[0-9]{1,20}$" },
            { type: "integer", minimum: 0 },
          ],
          description: "Trade quote amount in integer lamports (decimal string or safe integer).",
        },
        side: {
          type: "string",
          enum: ["BUY", "SELL"],
          description: 'Trade side: "BUY" or "SELL" (default "BUY").',
        },
      },
      required: ["lamports"],
      additionalProperties: false,
    },
  },
  {
    name: "get_restream_quote",
    description:
      "Compute the exact doubling restream price and 50/25/25 survival/creator/treasury split for a run number.",
    inputSchema: {
      type: "object",
      properties: {
        run: {
          type: "integer",
          minimum: 2,
          description: "Target run number (run 1 is the initial launch; first restream is 2).",
        },
      },
      required: ["run"],
      additionalProperties: false,
    },
  },
  {
    name: "classify_origin",
    description:
      "Classify a meem source URL into its social platform (x, tiktok, instagram, reddit, youtube, facebook, threads, bluesky, farcaster, telegram, other, or upload).",
    inputSchema: {
      type: "object",
      properties: {
        url: {
          type: "string",
          maxLength: 500,
          description: "Source URL or upload identifier to classify.",
        },
      },
      required: ["url"],
      additionalProperties: false,
    },
  },
  {
    name: "simulate_launch",
    description:
      "Validate launch parameters and return a deterministic simulated launch receipt and expiry timestamp without signing or broadcasting.",
    inputSchema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          minLength: 1,
          maxLength: 32,
          description: "Coin display name (1 to 32 characters).",
        },
        symbol: {
          type: "string",
          minLength: 1,
          maxLength: 10,
          description: "Coin ticker symbol (1 to 10 characters).",
        },
        tier: {
          type: "string",
          enum: [...RUN_TIER_NAMES],
          description: "Run duration tier (FLASH through ANNUAL / 365d).",
        },
        sourceUrl: {
          type: "string",
          maxLength: 500,
          description: "Optional https source URL or /api/media/... path.",
        },
      },
      required: ["name", "symbol", "tier"],
      additionalProperties: false,
    },
  },
  {
    name: "prepare_launch",
    description:
      "Fill in a meemcoin launch and get a link where the user checks it and signs with their own wallet. Nothing is launched or paid until they sign. The coin is labelled as made with your agent name. Give the link to the user; do not open or sign it for them.",
    inputSchema: {
      type: "object",
      properties: {
        agent: {
          type: "string",
          minLength: 1,
          maxLength: 24,
          description: "Your agent's name, shown publicly on the coin.",
        },
        name: { type: "string", minLength: 1, maxLength: 32, description: "Coin name." },
        symbol: {
          type: "string",
          minLength: 2,
          maxLength: 10,
          description: "Ticker: 2 to 10 letters or numbers.",
        },
        tier: {
          type: "string",
          enum: [...RUN_TIER_NAMES],
          description: "How long the clock runs, FLASH (15 minutes) through ANNUAL (365 days).",
        },
        sourceUrl: {
          type: "string",
          maxLength: 500,
          description: "Public https link to the post or picture it is made from.",
        },
        text: {
          type: "string",
          maxLength: 500,
          description: "The words of the meem. Needed when there is no sourceUrl.",
        },
      },
      required: ["agent", "name", "symbol", "tier"],
      additionalProperties: false,
    },
  },
];

const RESOURCE_DEFINITIONS: readonly McpResourceDefinition[] = [
  {
    uri: "meems://config",
    name: "MEEMS Public Configuration",
    description:
      "Public deployment configuration (cluster, open flags, vault and curve addresses). Contains no secrets.",
    mimeType: "application/json",
  },
  {
    uri: "meems://rules",
    name: "MEEMS Protocol Rules",
    description:
      "Protocol fee splits, duration tiers up to 365 days, restream doubling schedule, and SERVER_MANAGED trust model.",
    mimeType: "application/json",
  },
];

const PLATFORM_DOMAINS: readonly (readonly [OriginPlatform, readonly string[]])[] = [
  ["x", ["x.com", "twitter.com", "t.co", "fxtwitter.com", "vxtwitter.com"]],
  ["tiktok", ["tiktok.com"]],
  ["instagram", ["instagram.com", "instagr.am"]],
  ["reddit", ["reddit.com", "redd.it"]],
  ["youtube", ["youtube.com", "youtu.be"]],
  ["facebook", ["facebook.com", "fb.com", "fb.watch"]],
  ["threads", ["threads.net", "threads.com"]],
  ["bluesky", ["bsky.app", "bsky.social"]],
  ["farcaster", ["warpcast.com", "farcaster.xyz"]],
  ["telegram", ["t.me", "telegram.me", "telegram.org"]],
];

function hostMatches(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

export function classifyOriginUrl(raw: string): {
  readonly url: string;
  readonly platform: OriginPlatform;
  readonly hostname: string | null;
  readonly isXPost: boolean;
} {
  const trimmed = raw.trim();
  if (
    trimmed === "" ||
    trimmed.toLowerCase() === "upload" ||
    trimmed.startsWith("/api/media/") ||
    trimmed.startsWith("upload:")
  ) {
    return { url: trimmed, platform: "upload", hostname: null, isXPost: false };
  }
  if (!URL.canParse(trimmed)) {
    throw new ToolValidationError("url must be a valid http(s) URL or upload reference");
  }
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ToolValidationError("url must use http or https");
  }
  const hostname = parsed.hostname.toLowerCase();
  for (const [platform, domains] of PLATFORM_DOMAINS) {
    if (domains.some((domain) => hostMatches(hostname, domain))) {
      return {
        url: parsed.href,
        platform,
        hostname,
        isXPost: platform === "x" && xPostUrl(parsed.href) !== null,
      };
    }
  }
  return { url: parsed.href, platform: "other", hostname, isXPost: false };
}

function mcpJson(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: MCP_CORS_HEADERS });
}

function rpcResult(id: JsonRpcId, result: unknown): Response {
  return mcpJson({ jsonrpc: "2.0", id, result });
}

function rpcError(id: JsonRpcId, code: number, message: string, status = 200): Response {
  return mcpJson({ jsonrpc: "2.0", id, error: { code, message } }, status);
}

function readRpcId(value: unknown): JsonRpcId {
  if (typeof value === "string" || typeof value === "number" || value === null) {
    return value;
  }
  return null;
}

function isRunTier(value: unknown): value is RunTier {
  return typeof value === "string" && Object.hasOwn(RUN_SECONDS, value);
}

function parseLamportsArg(value: unknown): bigint {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^\d{1,20}$/.test(trimmed)) {
      throw new ToolValidationError("lamports must be a non-negative integer string");
    }
    return BigInt(trimmed);
  }
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new ToolValidationError("lamports must be a non-negative safe integer");
    }
    return BigInt(value);
  }
  throw new ToolValidationError("lamports is required and must be a non-negative integer");
}

function parseFeedArg(value: unknown): CoinFeed {
  if (value === undefined) {
    return "HOT";
  }
  if (typeof value !== "string") {
    throw new ToolValidationError(`feed must be one of ${FEEDS.join(", ")}`);
  }
  const upper = value.trim().toUpperCase();
  const found = FEEDS.find((feed) => feed === upper);
  if (!found) {
    throw new ToolValidationError(`feed must be one of ${FEEDS.join(", ")}`);
  }
  return found;
}

function parseLimitArg(value: unknown): number {
  if (value === undefined) {
    return 20;
  }
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1 || value > 100) {
    throw new ToolValidationError("limit must be an integer between 1 and 100");
  }
  return value;
}

async function runListMeemcoins(args: Json, ctx: McpContext): Promise<unknown> {
  const feed = parseFeedArg(args["feed"]);
  const limit = parseLimitArg(args["limit"]);
  const rawQ = args["q"] === undefined ? "" : text(args["q"], "q", 44);
  const q = rawQ.toLowerCase();
  const at = ctx.now();
  const volumes = ctx.store.dayVolumes(at);

  const matches = (name: string, symbol: string, mint: string): boolean =>
    q === "" ||
    name.toLowerCase().includes(q) ||
    symbol.toLowerCase().includes(q) ||
    mint.toLowerCase() === q;

  const own = ctx.store.coinRows().flatMap((row) => {
    const mint = str(row, "mint");
    const run = ctx.store.currentRun(mint);
    const entry = {
      row,
      mint,
      createdAt: num(row, "created_at"),
      endsAt: run?.endsAt ?? 0,
      alive: run === null || at < run.endsAt,
      graduated: num(row, "graduated") === 1,
      volume: volumes.get(mint) ?? 0n,
    };
    const inFeed = {
      NEW: true,
      HOT: entry.alive,
      ENDING: run !== null && entry.alive,
      GRADUATED: entry.graduated,
      DEAD: !entry.alive,
    }[feed];
    return inFeed && matches(str(row, "name"), str(row, "symbol"), mint) ? [entry] : [];
  });

  own.sort((a, b) => {
    if (feed === "ENDING") {
      return a.endsAt - b.endsAt;
    }
    if (feed === "DEAD") {
      return b.endsAt - a.endsAt;
    }
    if (feed === "HOT" && a.volume !== b.volume) {
      return a.volume > b.volume ? -1 : 1;
    }
    return b.createdAt - a.createdAt;
  });

  const pageRows = own.slice(0, limit).map((entry) => entry.row);
  const coins = await ctx.ownCoins(pageRows);
  return { feed, query: rawQ, count: coins.length, coins };
}

async function runGetMeemcoin(args: Json, ctx: McpContext): Promise<unknown> {
  const mint = args["mint"];
  if (!isAddress(mint)) {
    throw new ToolValidationError("mint must be a valid Solana address");
  }
  const coin = await ctx.findCoin(mint);
  const run = ctx.store.currentRun(mint);
  const holders = run ? ctx.store.holders(mint, run, ctx.now()) : [];
  return {
    coin,
    king: holders[0] ?? null,
    holdersCount: holders.length,
  };
}

function runGetLeaderboard(args: Json, ctx: McpContext): unknown {
  const rawKind = args["kind"] === undefined ? "survivors" : args["kind"];
  if (typeof rawKind !== "string") {
    throw new ToolValidationError('kind must be "kings" or "survivors"');
  }
  const normalized = rawKind.trim().toLowerCase();
  if (normalized !== "kings" && normalized !== "survivors") {
    throw new ToolValidationError('kind must be "kings" or "survivors"');
  }
  const board: Board = normalized === "kings" ? "KINGS" : "SURVIVORS";
  const standings = ctx.store.standings(board, ctx.now());
  return { kind: normalized, board, count: standings.length, standings };
}

function runGetProfile(args: Json, ctx: McpContext): unknown {
  const raw = args["wallet"];
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new ToolValidationError("wallet is required");
  }
  const cleaned = raw.trim();
  const wallet = isAddress(cleaned) ? cleaned : ctx.store.walletOf(cleaned);
  if (!wallet) {
    throw new ToolValidationError("wallet must be a valid Solana address or known handle");
  }
  const profile = ctx.store.profile(wallet, ctx.now());
  const holdings = ctx.store.holdings(wallet);
  return { profile, holdings };
}

function runWhoami(ctx: McpContext): unknown {
  if (!ctx.agent) {
    throw new ToolValidationError(
      "No agent key. Make one at meems.fun/agents and send it as Authorization: Bearer <key>.",
    );
  }
  const { wallet, label } = ctx.agent;
  return {
    key: label,
    wallet,
    profile: ctx.store.profile(wallet, ctx.now()),
    holdings: ctx.store.holdings(wallet),
    can: ["read this account", "prepare launches only this wallet can sign"],
    cannot: ["sign or send transactions", "trade", "move money", "change the profile"],
  };
}

function runQuoteTrade(args: Json): unknown {
  const lamports = parseLamportsArg(args["lamports"]);
  const rawSide = args["side"] === undefined ? "BUY" : args["side"];
  if (typeof rawSide !== "string") {
    throw new ToolValidationError('side must be "BUY" or "SELL"');
  }
  const side = rawSide.trim().toUpperCase();
  if (side !== "BUY" && side !== "SELL") {
    throw new ToolValidationError('side must be "BUY" or "SELL"');
  }
  const split = splitTrade(side, lamports);
  const netLamports = lamports - split.fee;
  return {
    side,
    lamports: lamports.toString(),
    feeLamports: split.fee.toString(),
    netLamports: netLamports.toString(),
    protocolPartLamports: split.protocolPart.toString(),
    creatorPartLamports: split.creatorPart.toString(),
    survivalPartLamports: split.survivalPart.toString(),
    treasuryPartLamports: split.treasuryPart.toString(),
    communityPartLamports: split.communityPart.toString(),
    dustLamports: split.dust.toString(),
    buyFeeBps: (side === "BUY" ? BUY_FEE_BPS : 0n).toString(),
    curveFeeBps: CURVE_FEE_BPS.toString(),
    protocolShareOfFeeBps: CURVE_PROTOCOL_BPS.toString(),
  };
}

function runGetRestreamQuote(args: Json): unknown {
  const run = args["run"];
  if (typeof run !== "number" || !Number.isSafeInteger(run) || run < 2) {
    throw new ToolValidationError("run must be an integer >= 2");
  }
  const price = restreamPrice(run);
  const split = splitRestream(price);
  return {
    run,
    priceLamports: price.toString(),
    survivalPartLamports: split.survivalPart.toString(),
    creatorPartLamports: split.creatorPart.toString(),
    treasuryPartLamports: split.treasuryPart.toString(),
    vaultTransferLamports: split.vaultTransfer.toString(),
    splitRatio: "50/25/25",
  };
}

function runClassifyOrigin(args: Json): unknown {
  const url = args["url"];
  if (typeof url !== "string" || url.length > 500) {
    throw new ToolValidationError("url must be a string up to 500 characters");
  }
  return classifyOriginUrl(url);
}

async function runSimulateLaunch(args: Json, ctx: McpContext): Promise<unknown> {
  const name = text(args["name"], "name", 32, 1);
  const symbol = text(args["symbol"], "symbol", 10, 1).toUpperCase();
  if (!/^[A-Z0-9_-]{1,10}$/.test(symbol)) {
    throw new ToolValidationError("symbol must be 1 to 10 alphanumeric, _ or - characters");
  }
  const rawTier =
    typeof args["tier"] === "string" ? args["tier"].trim().toUpperCase() : args["tier"];
  if (!isRunTier(rawTier)) {
    throw new ToolValidationError(`tier must be one of ${RUN_TIER_NAMES.join(", ")}`);
  }

  // Every launch graduates at 200 SOL; it is not a choice.
  const mode = LAUNCH_TIER;

  let origin: ReturnType<typeof classifyOriginUrl> = {
    url: "upload",
    platform: "upload",
    hostname: null,
    isXPost: false,
  };
  if (args["sourceUrl"] !== undefined && args["sourceUrl"] !== null && args["sourceUrl"] !== "") {
    if (typeof args["sourceUrl"] !== "string" || args["sourceUrl"].length > 500) {
      throw new ToolValidationError("sourceUrl must be a string up to 500 characters");
    }
    const rawSource = args["sourceUrl"].trim();
    if (!rawSource.startsWith("/api/media/") && rawSource.toLowerCase() !== "upload") {
      httpsUrl(rawSource, "sourceUrl");
    }
    origin = classifyOriginUrl(rawSource);
  }

  const startedAt = ctx.now();
  const durationSeconds = RUN_SECONDS[rawTier];
  const expiresAt = startedAt + durationSeconds;

  const receiptInput = JSON.stringify({
    name,
    symbol,
    tier: rawTier,
    mode,
    origin: origin.url,
    startedAt,
    expiresAt,
  });
  const receiptId = `sim_${(await sha256Hex(receiptInput)).slice(0, 24)}`;

  return {
    simulated: true,
    trustLevel: "SERVER_MANAGED",
    receiptId,
    name,
    symbol,
    tier: rawTier,
    mode,
    origin,
    startedAt,
    durationSeconds,
    expiresAt,
    graduationLamports: GRADUATION_LAMPORTS[mode].toString(),
    feeSplitBps: {
      creatorBps: COLLECTED_SPLIT.creatorBps.toString(),
      survivalBps: COLLECTED_SPLIT.survivalBps.toString(),
      treasuryBps: COLLECTED_SPLIT.treasuryBps.toString(),
      communityBps: COLLECTED_SPLIT.communityBps.toString(),
    },
    note: "Simulation only. No on-chain transaction was signed or broadcast.",
  };
}

/** Saves a filled-in launch and returns the link where a person signs it. */
async function runPrepareLaunch(args: Json, ctx: McpContext): Promise<unknown> {
  const word = (key: string, max: number): string => {
    const value = typeof args[key] === "string" ? args[key].trim() : "";
    if (value.length > max) {
      throw new ToolValidationError(`${key} must be at most ${max} characters`);
    }
    return value;
  };
  const [agent, name] = [word("agent", 24) || (ctx.agent?.label ?? ""), word("name", 32)];
  const symbol = word("symbol", 10).toUpperCase();
  const tier = word("tier", 20).toUpperCase();
  const [source, words] = [word("sourceUrl", 500), word("text", 500)];
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(agent)) {
    throw new ToolValidationError("agent must be a plain name: letters, numbers, spaces, . _ -");
  }
  if (name === "" || !/^[A-Z0-9]{2,10}$/.test(symbol)) {
    throw new ToolValidationError("name is required, and symbol is 2 to 10 letters or numbers");
  }
  if (!isRunTier(tier)) {
    throw new ToolValidationError(`tier must be one of ${RUN_TIER_NAMES.join(", ")}`);
  }
  if (source === "" && words === "") {
    throw new ToolValidationError("give a sourceUrl or some text for the meem");
  }
  const blank: Meem = {
    kind: "POST",
    mediaUrl: null,
    sourceUrl: null,
    authorName: null,
    authorHandle: null,
    text: null,
  };
  const found = source === "" ? blank : await ctx.readMeem(source);
  const meem = { ...found, text: found.text ?? (words || null) };
  const body = JSON.stringify({ name, symbol, runTier: tier, meem });
  const id = crypto.randomUUID();
  const owner = ctx.agent?.wallet ?? null;
  ctx.store.addDraft(id, agent, body, ctx.now(), owner);
  if (owner !== null) {
    ctx.draftReady({ id, wallet: owner, agent, symbol });
  }
  return {
    preparedFor: owner,
    launchUrl: `${ctx.origin}/launch?draft=${id}`,
    launchesOpen: ctx.config.launchesOpen,
    expiresAt: ctx.now() + DRAFT_SECONDS,
    label: `Made with ${agent}`,
    note: "Not launched yet. The user opens launchUrl, checks it and signs with their own wallet.",
  };
}

async function executeTool(
  name: string,
  args: Json,
  ctx: McpContext,
): Promise<{ readonly known: boolean; readonly result?: unknown }> {
  switch (name) {
    case "whoami":
      return { known: true, result: runWhoami(ctx) };
    case "list_meemcoins":
      return { known: true, result: await runListMeemcoins(args, ctx) };
    case "get_meemcoin":
      return { known: true, result: await runGetMeemcoin(args, ctx) };
    case "get_leaderboard":
      return { known: true, result: runGetLeaderboard(args, ctx) };
    case "get_profile":
      return { known: true, result: runGetProfile(args, ctx) };
    case "quote_trade":
      return { known: true, result: runQuoteTrade(args) };
    case "get_restream_quote":
      return { known: true, result: runGetRestreamQuote(args) };
    case "classify_origin":
      return { known: true, result: runClassifyOrigin(args) };
    case "simulate_launch":
      return { known: true, result: await runSimulateLaunch(args, ctx) };
    case "prepare_launch":
      return { known: true, result: await runPrepareLaunch(args, ctx) };
    default:
      return { known: false };
  }
}

function readResource(
  uri: string,
  ctx: McpContext,
): {
  readonly uri: string;
  readonly mimeType: string;
  readonly text: string;
} | null {
  if (uri === "meems://config") {
    return {
      uri,
      mimeType: "application/json",
      text: JSON.stringify({
        ...publicConfig(ctx.config),
        trustLevel: "SERVER_MANAGED",
      }),
    };
  }
  if (uri === "meems://rules") {
    const restreamSchedule = [2, 3, 4, 5, 6, 7].map((run) => {
      const price = restreamPrice(run);
      const split = splitRestream(price);
      return {
        run,
        priceLamports: price.toString(),
        survivalPartLamports: split.survivalPart.toString(),
        creatorPartLamports: split.creatorPart.toString(),
        treasuryPartLamports: split.treasuryPart.toString(),
      };
    });
    return {
      uri,
      mimeType: "application/json",
      text: JSON.stringify({
        trustLevel: "SERVER_MANAGED",
        trustModel:
          "Launchpad state, run settlement, and restream accounting are server-managed in a Cloudflare Durable Object backed by verified Solana transactions. No unsigned mainnet mutations are performed.",
        lamportsPerSol: LAMPORTS_PER_SOL.toString(),
        qualifyingHoldLamports: QUALIFYING_LAMPORTS.toString(),
        fees: {
          buyFeeBps: BUY_FEE_BPS.toString(),
          curveFeeBps: CURVE_FEE_BPS.toString(),
          curveProtocolShareBps: CURVE_PROTOCOL_BPS.toString(),
          externalSwapFeeBps: EXTERNAL_SWAP_FEE_BPS.toString(),
          collectedSplitBps: {
            creatorBps: COLLECTED_SPLIT.creatorBps.toString(),
            survivalBps: COLLECTED_SPLIT.survivalBps.toString(),
            treasuryBps: COLLECTED_SPLIT.treasuryBps.toString(),
            communityBps: COLLECTED_SPLIT.communityBps.toString(),
          },
        },
        graduationLamports: {
          QUICK: GRADUATION_LAMPORTS.QUICK.toString(),
          STANDARD: GRADUATION_LAMPORTS.STANDARD.toString(),
          HIGH: GRADUATION_LAMPORTS.HIGH.toString(),
        },
        durationTiersSeconds: RUN_SECONDS,
        maxDurationDays: Math.floor(RUN_SECONDS.ANNUAL / 86_400),
        restreamSchedule,
      }),
    };
  }
  return null;
}

export async function handleMcpRequest(request: Request, ctx: McpContext): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
  }

  if (request.method === "GET") {
    return mcpJson({
      name: MCP_SERVER_NAME,
      version: MCP_SERVER_VERSION,
      protocolVersion: MCP_PROTOCOL_VERSION,
      endpoint: MCP_ENDPOINT,
      trustLevel: "SERVER_MANAGED",
      tools: TOOL_DEFINITIONS.map((tool) => ({
        name: tool.name,
        description: tool.description,
      })),
      resources: RESOURCE_DEFINITIONS.map((resource) => ({
        uri: resource.uri,
        name: resource.name,
        description: resource.description,
      })),
    });
  }

  if (request.method !== "POST") {
    return mcpJson({ error: "Use GET, POST, or OPTIONS" }, 405);
  }

  let parsed: unknown;
  try {
    const bytes = await readBytes(request, MAX_MCP_BODY_BYTES);
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return rpcError(null, -32700, "Parse error");
  }

  if (!isRecord(parsed) || parsed["jsonrpc"] !== "2.0" || typeof parsed["method"] !== "string") {
    return rpcError(isRecord(parsed) ? readRpcId(parsed["id"]) : null, -32600, "Invalid Request");
  }

  const hasId = Object.hasOwn(parsed, "id");
  const id = readRpcId(parsed["id"]);
  const method = parsed["method"];
  const params = parsed["params"];

  if (!hasId && method.startsWith("notifications/")) {
    return new Response(null, { status: 202, headers: MCP_CORS_HEADERS });
  }

  switch (method) {
    case "initialize":
      return rpcResult(id, {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
      });

    case "ping":
      return rpcResult(id, {});

    case "tools/list":
      return rpcResult(id, { tools: TOOL_DEFINITIONS });

    case "tools/call": {
      if (!isRecord(params) || typeof params["name"] !== "string") {
        return rpcError(id, -32602, "Invalid params: name is required");
      }
      const rawArgs = params["arguments"];
      if (rawArgs !== undefined && !isRecord(rawArgs)) {
        return rpcError(id, -32602, "Invalid params: arguments must be an object");
      }
      const args: Json = rawArgs ?? {};
      try {
        const execution = await executeTool(params["name"], args, ctx);
        if (!execution.known) {
          return rpcError(id, -32602, `Unknown tool: ${params["name"]}`);
        }
        return rpcResult(id, {
          content: [{ type: "text", text: JSON.stringify(execution.result) }],
          isError: false,
        });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Tool execution failed due to invalid input";
        return rpcResult(id, {
          content: [{ type: "text", text: JSON.stringify({ error: message }) }],
          isError: true,
        });
      }
    }

    case "resources/list":
      return rpcResult(id, { resources: RESOURCE_DEFINITIONS });

    case "resources/read": {
      if (!isRecord(params) || typeof params["uri"] !== "string") {
        return rpcError(id, -32602, "Invalid params: uri is required");
      }
      const resource = readResource(params["uri"], ctx);
      if (!resource) {
        return rpcError(id, -32602, `Unknown resource: ${params["uri"]}`);
      }
      return rpcResult(id, { contents: [resource] });
    }

    default:
      return rpcError(id, -32601, `Method not found: ${method}`);
  }
}
