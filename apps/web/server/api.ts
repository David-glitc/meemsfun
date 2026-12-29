/** The stateful API: one instance runs inside the Durable Object and owns the store. */
import {
  DEFAULT_CREATOR_SHARE_BPS,
  grossFromSellProceeds,
  isCreatorShare,
  RUN_SECONDS,
  type RunTier,
  splitCurveTrade,
} from "@meems/protocol/launchpad";
import type {
  AuthAction,
  Board,
  Coin,
  CoinFeed,
  Meem,
  Profile,
  Venue,
} from "../src/lib/launchpad/types.ts";
import { findReaction } from "../src/lib/reactions.ts";
import {
  parseTransaction,
  readBurn,
  readCurvePool,
  readGraduatedPool,
  readLaunch,
  readLaunchBuy,
  readRestreamIntent,
  readRestreamPayment,
  readTrade,
  touchedMints,
} from "./chain.ts";
import { num, type Row, str, strOrNull } from "./db.ts";
import type { Config } from "./env.ts";
import { loadSolPrice } from "./external.ts";
import {
  address,
  assertSameOrigin,
  errorResponse,
  HASH,
  HttpError,
  httpsUrl,
  isAddress,
  isRecord,
  type Json,
  json,
  optionalText,
  parseJson,
  readJson,
  sha256Hex,
  text,
  txSignature,
} from "./http.ts";
import {
  associatedTokenAddress,
  base58Encode,
  DAMM_V2_PROGRAM,
  graduatedPoolCandidates,
  sameSecret,
  verifySigned,
} from "./keys.ts";
import { handleMcpRequest } from "./mcp.ts";
import {
  MEDIA_CHUNK_BYTES,
  type MediaStorage,
  MemoryMediaStore,
  readMediaUpload,
  serveBytesResponse,
  serveMediaResponse,
} from "./media.ts";
import {
  type Found,
  findEmbed,
  findPost,
  linkMeem,
  MEDIA_PATH,
  readMeem,
  readPage,
  socialLinks,
  withoutPhotoLink,
  xPostUrl,
} from "./meem.ts";
import type { Ops } from "./ops.ts";
import { loadPicture } from "./picture.ts";
import { type Push, readEndpoint } from "./push.ts";
import { type Fetch, parsedTokenAmount, readAccounts, type SolanaRpc } from "./rpc.ts";
import { assertPublicUrl, fetchImage, fetchPublic, type Image, imageType } from "./safe-fetch.ts";
import { DRAFT_SECONDS, type Store } from "./store.ts";
import { readXAccount } from "./x-account.ts";

const RESERVED_HANDLES = new Set(
  "meems meem admin administrator support help official team mod moderator root system treasury security staff api null undefined".split(
    " ",
  ),
);
const FEEDS: readonly CoinFeed[] = ["NEW", "HOT", "ENDING", "GRADUATED", "DEAD"];
const VENUES: readonly Venue[] = ["MEEMS", "METEORA"];
const BOARDS: readonly Board[] = ["SURVIVORS", "HOLDERS", "KINGS", "TRADERS", "CREATORS"];
const PAGE = 100;
/** How many live agent keys one wallet may hold, and how long a key may live. */
const MAX_AGENT_KEYS = 5;
const AGENT_KEY_DAYS: readonly number[] = [1, 7, 30, 90];
const CHAIN_TTL_SECONDS = 15;
const EXTERNAL_TTL_SECONDS = 60;
/** Pool swaps are indexed from Solana into the cache, then served for this long. */
const MARKET_TTL_SECONDS = 30;
/** Incomplete or failed pool indexing retries soon instead of waiting a full cache window. */
const MARKET_RETRY_SECONDS = 5;
const MARKET_SIGNATURE_LIMIT = 50;
const MARKET_TX_BATCH = 5;
const MARKET_TX_DEADLINE_MS = 5_000;
const MARKET_REFRESH_DEADLINE_MS = 2_500;
/** After a failed or slow chain read, serve cached data instead of stalling every request. */
const CHAIN_FAILURE_BACKOFF_SECONDS = 30;
const CHAIN_READ_DEADLINE_MS = 2_500;
/** A slow SOL price feed must not hold up coin pages; the last durable price still serves. */
const SOL_PRICE_DEADLINE_MS = 1_200;

async function deadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Chain read timed out")), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export type LaunchpadDeps = {
  readonly store: Store;
  readonly ops?: Ops;
  readonly push: Push;
  readonly media?: MediaStorage;
  readonly config: Config;
  readonly rpc: SolanaRpc;
  readonly fetcher: Fetch;
  readonly jupiterKey: string | undefined;
  readonly adminToken: string | undefined;
  /** Unix seconds. */
  readonly now: () => number;
  /** Asks for `settleDueRuns` to be called at this time. */
  readonly wakeAt: (seconds: number) => void;
  /** Lets a slow cache refresh finish after the reply has gone out. */
  readonly waitUntil?: (promise: Promise<unknown>) => void;
};

const isRunTier = (value: unknown): value is RunTier =>
  typeof value === "string" && Object.hasOwn(RUN_SECONDS, value);

function pick<T extends string>(options: readonly T[], value: string | null, name: string): T {
  const found = options.find((option) => option === value);
  if (!found) {
    throw new HttpError(400, `${name} must be one of ${options.join(", ")}`);
  }
  return found;
}

/** How far a hooked launch's stop time may sit from launch time plus its run, for clock drift. */
const EXPIRY_SLACK_SECONDS = 300;
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";

export class Launchpad {
  private readonly deps: LaunchpadDeps;
  private readonly media: MediaStorage;
  private readonly hits = new Map<string, { readonly until: number; count: number }>();
  private readonly failedAt = new Map<string, number>();
  private solPriceLoaded = false;
  private solPrice: { readonly micro: number; readonly at: number } | null = null;
  private chainFailedAt = -Infinity;
  /** Coins already checked for a launch first buy that was not recorded, or are cooling down after a failed read. */
  private readonly launchSync = new Map<
    string,
    { readonly done: boolean; readonly until: number }
  >();
  private readonly launchInFlight = new Map<string, Promise<void>>();
  /** One on-chain pool swap index per coin at a time. */
  private readonly marketInFlight = new Map<string, Promise<void>>();

  constructor(deps: LaunchpadDeps) {
    this.deps = deps;
    this.media = deps.media ?? new MemoryMediaStore();
    this.scheduleSettlement();
  }

  /** Fixed-window limit. Kept in memory: losing it on a restart only resets the window. */
  limit(key: string, max: number, seconds: number): void {
    const now = this.deps.now();
    if (this.hits.size > 20_000) {
      for (const [k, entry] of this.hits) {
        if (entry.until <= now) {
          this.hits.delete(k);
        }
      }
    }
    const entry = this.hits.get(key);
    if (!entry || entry.until <= now) {
      this.hits.set(key, { until: now + seconds, count: 1 });
      return;
    }
    entry.count += 1;
    if (entry.count > max) {
      throw new HttpError(429, "Too many requests. Wait a moment and try again.");
    }
  }

  async handle(request: Request): Promise<Response> {
    try {
      return await this.route(request);
    } catch (error) {
      return errorResponse(error);
    }
  }

  private async route(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const ip = request.headers.get("cf-connecting-ip") ?? "local";
    const parts = url.pathname.split("/").slice(2).map(decodePart);
    const [resource = "", id, sub] = parts;
    if (parts.length > 3) {
      throw new HttpError(404, "Not found");
    }
    if (resource === "admin") {
      return this.admin(request, id, ip);
    }
    if (resource === "mcp" && id === undefined) {
      if (request.method !== "OPTIONS") {
        this.limit(`mcp:${ip}`, 120, 60);
      }
      const agent = await this.agentOf(request);
      if (agent === "BAD") {
        return Response.json(
          { error: "That agent key is wrong, expired or revoked. Make a new one at /agents." },
          { status: 401, headers: { "www-authenticate": 'Bearer realm="meems"' } },
        );
      }
      return handleMcpRequest(request, {
        agent,
        store: this.deps.store,
        config: this.deps.config,
        now: this.deps.now,
        findCoin: (mint) => this.findCoin(mint),
        ownCoins: (rows) => this.ownCoins(rows),
        origin: url.origin,
        readMeem: async (source) => this.resolveMeem({ url: source }, url.host),
        draftReady: (draft) => {
          this.deps.push.draftReady(draft, this.deps.now());
          this.scheduleSettlement();
        },
      });
    }
    if (request.method === "GET") {
      this.limit(`get:${ip}`, 300, 60);
      return this.read(resource, id, sub, url, request.headers.get("range"));
    }
    if (request.method !== "POST") {
      throw new HttpError(405, "Use GET or POST");
    }
    assertSameOrigin(request);
    this.limit(`post:${ip}`, 60, 60);
    return this.write(
      request,
      `${resource}${id ? "/:id" : ""}${sub ? `/${sub}` : ""}`,
      id,
      url,
      ip,
    );
  }

  private async read(
    resource: string,
    id: string | undefined,
    sub: string | undefined,
    url: URL,
    rangeHeader: string | null,
  ): Promise<Response> {
    const { store, now } = this.deps;
    if (resource === "coins" && id === undefined) {
      return this.listCoins(url);
    }
    if (resource === "coins" && id !== undefined) {
      const mint = address(id, "mint");
      if (sub === "trades") {
        const row = store.coinRow(mint);
        if (row && num(row, "hidden") === 0) {
          await this.ensureLaunchTrade(row);
          const refreshing = this.refreshMarketTrades(row);
          this.deps.waitUntil?.(refreshing);
          await deadline(refreshing, MARKET_REFRESH_DEADLINE_MS).catch(() => undefined);
          return json({ trades: store.allTrades(mint) });
        }
        return json({ trades: [] });
      }
      if (sub === "comments") {
        return json({ comments: store.comments(mint) });
      }
      if (sub === "holders") {
        const run = store.currentRun(mint);
        const holders = run ? store.holders(mint, run, now()) : [];
        return json({ king: holders[0] ?? null, holders });
      }
      if (sub === undefined) {
        return json({ coin: await this.findCoin(mint) });
      }
    }
    if (resource === "profiles" && id !== undefined) {
      const wallet = isAddress(id) ? id : store.walletOf(id);
      if (!wallet) {
        throw new HttpError(404, "Nobody has that handle");
      }
      if (sub === undefined) {
        return json({ profile: store.profile(wallet, now()) });
      }
      if (sub === "holdings") {
        return json({ holdings: store.holdings(wallet) });
      }
      if (sub === "whitelist") {
        return json({ joined: store.isWhitelisted(wallet) });
      }
      if (sub === "earnings") {
        return json({ earnings: store.earnings(wallet) });
      }
      if (sub === "trades") {
        return json({ trades: store.activity({ wallet }) });
      }
      if (sub === "coins") {
        return json({ coins: await this.ownCoins(store.coinRowsBy(wallet)) });
      }
    }
    if (resource === "whitelist" && id === undefined) {
      return json({ count: store.whitelistCount() });
    }
    if (resource === "drafts" && id !== undefined && sub === undefined) {
      const draft = store.draft(id, now());
      if (!draft) {
        throw new HttpError(404, "That launch link has run out. Ask your agent for a new one.");
      }
      return json({ draft: { ...JSON.parse(draft.body), agent: draft.agent, for: draft.owner } });
    }
    if (resource === "push" && id === "key") {
      return json({ key: await this.deps.push.publicKey() });
    }
    if (resource === "activity" && id === undefined) {
      return json({ trades: store.activity() });
    }
    if (resource === "leaderboard" && id === undefined) {
      const board = pick(BOARDS, url.searchParams.get("board") ?? "SURVIVORS", "board");
      return json({ board, standings: store.standings(board, now()) });
    }
    if (resource === "picture" && id === undefined) {
      return loadPicture(url.searchParams.get("url"), this.deps.fetcher);
    }
    if (resource === "media" && id !== undefined && sub === undefined) {
      return this.serveMedia(id, rangeHeader);
    }
    if (resource === "metadata" && id !== undefined && sub === undefined) {
      const found = HASH.test(id) ? store.metadata(id) : null;
      if (!found) {
        throw new HttpError(404, "No such metadata");
      }
      return new Response(found.body, {
        headers: {
          "content-type": "application/json",
          "cache-control": "public, max-age=86400",
          "access-control-allow-origin": "*",
          "x-content-type-options": "nosniff",
        },
      });
    }
    throw new HttpError(404, "Not found");
  }

  private async write(
    request: Request,
    route: string,
    id: string | undefined,
    url: URL,
    ip: string,
  ): Promise<Response> {
    const { store, now } = this.deps;
    switch (route) {
      case "coins":
        this.limit(`chain:${ip}`, 30, 60);
        return this.registerCoin(await readJson(request), url.origin);
      case "trades":
        this.limit(`chain:${ip}`, 30, 60);
        return this.recordTrade(await readJson(request, 1_024));
      case "push":
        this.deps.push.save(await readJson(request, 8_192), now());
        this.scheduleSettlement();
        return json({ on: true });
      case "push/:id": {
        pick(["off"], id ?? null, "action");
        this.deps.push.remove(readEndpoint((await readJson(request, 2_048))["endpoint"]));
        return json({ on: false });
      }
      case "restreams":
        this.limit(`chain:${ip}`, 30, 60);
        return this.recordRestream(await readJson(request, 1_024));
      case "burns":
        this.limit(`chain:${ip}`, 30, 60);
        return this.recordBurn(await readJson(request, 1_024));
      case "coins/:id/comments": {
        const { wallet, payload } = await this.signed(request, "comment");
        const mint = address(id, "mint");
        if (payload["mint"] !== mint) {
          throw new HttpError(400, "The signed comment is for another coin");
        }
        this.limit(`comment:${wallet}`, 10, 60);
        await this.findCoin(mint);
        const reaction =
          payload["reaction"] === undefined || payload["reaction"] === null
            ? null
            : findReaction(String(payload["reaction"]));
        if (payload["reaction"] != null && reaction === null) {
          throw new HttpError(400, "That reaction is not one of ours");
        }
        const comment = store.addComment(
          mint,
          wallet,
          text(payload["text"], "text", 500, reaction ? 0 : 1),
          now(),
          reaction?.id ?? null,
        );
        return json({ comment }, 201);
      }
      case "profiles": {
        const { wallet, payload } = await this.signed(request, "profile");
        this.limit(`profile:${wallet}`, 10, 60);
        return json({ profile: this.saveProfile(wallet, payload) });
      }
      case "follows": {
        const action = pick(["follow", "unfollow"], url.searchParams.get("action"), "action");
        const { wallet, payload } = await this.signed(request, action);
        const target = address(payload["target"], "target");
        if (target === wallet) {
          throw new HttpError(400, "You cannot follow yourself");
        }
        this.limit(`follow:${wallet}`, 60, 60);
        store.setFollow(wallet, target, action === "follow");
        return json({ following: action === "follow" });
      }
      case "x":
        this.limit(`x:${ip}`, 10, 600);
        return this.proveX(await readJson(request, 8_192), url.origin);
      case "whitelist": {
        const { wallet } = await this.signed(request, "whitelist");
        this.limit(`whitelist:${ip}`, 20, 3_600);
        store.joinWhitelist(wallet, now());
        return json({ joined: true }, 201);
      }
      case "ambassadors": {
        const { wallet, payload } = await this.signed(request, "ambassador");
        this.limit(`ambassador:${ip}`, 10, 3_600);
        const x = text(payload["x"], "x", 16, 1).replace(/^@/, "");
        if (!/^[A-Za-z0-9_]{1,15}$/.test(x)) {
          throw new HttpError(400, "That is not an X handle");
        }
        const telegram = optionalText(payload["telegram"], "telegram", 33);
        store.applyAmbassador(
          wallet,
          {
            x,
            telegram: telegram === null || telegram === "" ? null : telegram.replace(/^@/, ""),
            region: text(payload["region"], "region", 60, 2),
            audience: text(payload["audience"], "audience", 300, 2),
            plan: text(payload["plan"], "plan", 1_000, 10),
          },
          now(),
        );
        return json({ applied: true }, 201);
      }
      case "drafts": {
        // Signed by the wallet itself: an owner only ever sees drafts made with their own keys.
        const { wallet } = await this.signed(request, "drafts");
        this.limit(`drafts:${wallet}`, 30, 60);
        const drafts = store.drafts(wallet, now()).flatMap((row) => {
          let parsed: unknown;
          try {
            parsed = JSON.parse(row.body);
          } catch {
            return [];
          }
          if (!isRecord(parsed)) {
            return [];
          }
          const { name, symbol, runTier, meem } = parsed;
          if (typeof name !== "string" || typeof symbol !== "string" || !isRunTier(runTier)) {
            return [];
          }
          const preview =
            isRecord(meem) && typeof meem["text"] === "string"
              ? meem["text"].trim().slice(0, 180) || null
              : null;
          return [
            {
              id: row.id,
              agent: row.agent,
              name,
              symbol,
              runTier,
              createdAt: row.at,
              expiresAt: row.at + DRAFT_SECONDS,
              preview,
            },
          ];
        });
        return json({ drafts });
      }
      case "agent-keys": {
        // One signed action covers making, listing and revoking, so each needs the wallet itself.
        const { wallet, payload } = await this.signed(request, "agent-key");
        this.limit(`agent-key:${wallet}`, 20, 3_600);
        const verb = pick(["create", "list", "revoke"], String(payload["do"]), "do");
        if (verb === "create") {
          if (store.agentKeys(wallet, now()).length >= MAX_AGENT_KEYS) {
            throw new HttpError(409, `You have ${MAX_AGENT_KEYS} keys. Revoke one first.`);
          }
          const days = payload["days"];
          if (typeof days !== "number" || !AGENT_KEY_DAYS.includes(days)) {
            throw new HttpError(400, `days must be one of ${AGENT_KEY_DAYS.join(", ")}`);
          }
          const label = text(payload["label"], "label", 24, 1);
          if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(label)) {
            throw new HttpError(400, "Name the key with letters, numbers, spaces, . _ -");
          }
          const key = `meems_${base58Encode(crypto.getRandomValues(new Uint8Array(32)))}`;
          store.addAgentKey({
            hash: await sha256Hex(new TextEncoder().encode(key)),
            wallet,
            label,
            now: now(),
            expiresAt: now() + days * 86_400,
          });
          return json({ key, keys: store.agentKeys(wallet, now()) }, 201);
        }
        if (verb === "revoke") {
          store.revokeAgentKey(wallet, text(payload["id"], "id", 12, 12));
        }
        return json({ keys: store.agentKeys(wallet, now()) });
      }
      case "reports": {
        const { wallet, payload } = await this.signed(request, "report");
        this.limit(`report:${wallet}`, 10, 3_600);
        const kind = pick(["coin", "media", "comment"], String(payload["kind"]), "kind");
        const target = text(payload["id"], "id", 64, 1);
        store.addReport(kind, target, wallet, text(payload["reason"], "reason", 500, 3), now());
        return json({ reported: true }, 201);
      }
      case "meem/:id":
        if (id !== "resolve") {
          break;
        }
        this.limit(`resolve:${ip}`, 20, 60);
        return json(await this.resolvePost(await readJson(request, 2_048), url.hostname));
      case "media":
        return this.upload(request);
      case "metadata":
        this.limit(`metadata:${ip}`, 20, 60);
        return this.createMetadata(await readJson(request, 8_192), url.origin);
    }
    throw new HttpError(404, "Not found");
  }

  /** Verifies a signed JSON request and spends its nonce. */
  /** No header means a guest. A header that does not match a live key is refused, never ignored. */
  private async agentOf(
    request: Request,
  ): Promise<{ readonly wallet: string; readonly label: string } | null | "BAD"> {
    const header = request.headers.get("authorization");
    if (header === null) {
      return null;
    }
    const key = /^Bearer (meems_[1-9A-HJ-NP-Za-km-z]{30,60})$/.exec(header.trim())?.[1];
    if (!key) {
      return "BAD";
    }
    this.limit(`agent-auth:${key.slice(0, 16)}`, 240, 60);
    const hash = await sha256Hex(new TextEncoder().encode(key));
    return this.deps.store.agentFor(hash, this.deps.now()) ?? "BAD";
  }

  private async signed(
    request: Request,
    action: AuthAction,
  ): Promise<{ readonly wallet: string; readonly payload: Json }> {
    const body = await readJson(request);
    const { payload } = body;
    if (!isRecord(payload)) {
      throw new HttpError(400, "payload is required");
    }
    const now = this.deps.now();
    const { wallet, nonce } = await verifySigned(action, body, payload, now);
    this.deps.store.spendNonce(wallet, nonce, now);
    return { wallet, payload };
  }

  private saveProfile(wallet: string, payload: Json): Profile {
    const { store, now } = this.deps;
    const handle = text(payload["handle"], "handle", 20, 3).toLowerCase();
    if (!/^[a-z0-9_]+$/.test(handle)) {
      throw new HttpError(400, "A handle can use letters, digits and _");
    }
    if (RESERVED_HANDLES.has(handle)) {
      throw new HttpError(409, "That handle is reserved");
    }
    const avatarUrl = optionalText(payload["avatarUrl"], "avatarUrl", 200);
    const hash = avatarUrl === null ? null : MEDIA_PATH.exec(avatarUrl)?.[1];
    const isArt = avatarUrl !== null && /^\/assets\/(art|avatars)\/[\w-]+\.svg$/.test(avatarUrl);
    if (avatarUrl !== null && !isArt && !(hash && this.hasMedia(hash))) {
      throw new HttpError(400, "Upload the avatar first, then use its /api/media link");
    }
    store.saveProfile({
      wallet,
      handle,
      name: optionalText(payload["name"], "name", 32),
      bio: optionalText(payload["bio"], "bio", 200),
      avatarUrl,
      now: now(),
    });
    return store.profile(wallet, now());
  }

  /** Reads the X account behind a sign-in and gives its wallets the verified mark. */
  private async proveX(body: Json, origin: string): Promise<Response> {
    const { config, fetcher, store, now } = this.deps;
    if (!config.privyAppId) {
      throw new HttpError(503, "Connecting X is switched off right now");
    }
    const token = text(body["token"], "token", 4_096, 20);
    const { account, wallets } = await readXAccount(fetcher, config.privyAppId, origin, token);
    if (wallets.length === 0) {
      throw new HttpError(409, "This sign-in has no Solana wallet yet");
    }
    store.proveX(wallets, account.handle, now());
    const { pictureUrl, ...rest } = account;
    return json({ x: { ...rest, avatarUrl: await this.keepPicture(pictureUrl) } });
  }

  /** Copies a picture into our own storage, so a profile never depends on another site. */
  private async keepPicture(url: string | null): Promise<string | null> {
    const { store, fetcher, now } = this.deps;
    if (url === null) {
      return null;
    }
    try {
      const image = await fetchImage(url, "", fetcher);
      const hash = await sha256Hex(image.bytes);
      store.addMedia(hash, image.type, image.bytes.buffer, now());
      return store.hasMedia(hash) ? `/api/media/${hash}` : null;
    } catch {
      return null;
    }
  }

  // Coins

  private async solMicroUsd(): Promise<number | null> {
    const { config, fetcher, jupiterKey, now, store } = this.deps;
    if (config.cluster !== "mainnet-beta") {
      return null;
    }
    if (!this.solPriceLoaded) {
      this.solPriceLoaded = true;
      const saved = store.cached("sol-micro-usd");
      const micro = saved ? Number(saved.body) : Number.NaN;
      if (saved && Number.isFinite(micro) && micro > 0) {
        this.solPrice = { micro, at: saved.at };
      }
    }
    if (!this.solPrice || now() - this.solPrice.at > EXTERNAL_TTL_SECONDS) {
      const recentlyFailed = now() - (this.failedAt.get("sol") ?? 0) < 30;
      const micro = recentlyFailed
        ? null
        : await deadline(loadSolPrice(fetcher, jupiterKey), SOL_PRICE_DEADLINE_MS).catch(
            () => null,
          );
      if (micro !== null) {
        this.solPrice = { micro, at: now() };
        store.saveCache("sol-micro-usd", String(micro), now());
      } else if (!recentlyFailed) {
        this.failedAt.set("sol", now());
      }
    }
    // A price older than ten minutes is not shown as current.
    return this.solPrice && now() - this.solPrice.at < 600 ? this.solPrice.micro : null;
  }

  /** Reads curve and pool accounts for our own coins. Returns false when Solana did not answer. */
  private async refreshChain(rows: readonly Row[], force = false): Promise<boolean> {
    const { store, rpc, now } = this.deps;
    if (!force && now() - this.chainFailedAt < CHAIN_FAILURE_BACKOFF_SECONDS) {
      return false;
    }
    const at = now();
    const due = rows.filter(
      (row) =>
        str(row, "venue") === "MEEMS" && (force || at - num(row, "chain_at") >= CHAIN_TTL_SECONDS),
    );
    if (due.length === 0) {
      return true;
    }
    try {
      const known = due.map((row) => strOrNull(row, "graduated_pool") ?? str(row, "pool"));
      const accounts = await deadline(readAccounts(rpc, known, "base64"), CHAIN_READ_DEADLINE_MS);
      for (const [i, row] of due.entries()) {
        const mint = str(row, "mint");
        const account = accounts[i] ?? null;
        const graduatedPool = strOrNull(row, "graduated_pool");
        if (graduatedPool) {
          const pool = readGraduatedPool(account, mint, DAMM_V2_PROGRAM);
          if (pool) {
            store.saveGraduated(mint, graduatedPool, pool.sqrtPrice, pool.vaults, now());
          }
          continue;
        }
        const curve = readCurvePool(account, mint);
        if (!curve) {
          continue;
        }
        store.saveCurve(mint, curve.quoteReserve, curve.sqrtPrice, now());
        if (curve.migrated) {
          const candidates = await graduatedPoolCandidates(mint);
          const pools = await deadline(
            readAccounts(rpc, candidates, "base64"),
            CHAIN_READ_DEADLINE_MS,
          );
          for (const [j, candidate] of candidates.entries()) {
            const pool = readGraduatedPool(pools[j] ?? null, mint, DAMM_V2_PROGRAM);
            if (pool) {
              store.saveGraduated(mint, candidate, pool.sqrtPrice, pool.vaults, now());
            }
          }
        }
      }
      this.chainFailedAt = -Infinity;
      return true;
    } catch {
      if (!force) {
        this.chainFailedAt = now();
      }
      return false;
    }
  }

  /**
   * Backfills the launch first buy for coins registered before launch trades were indexed.
   * Runs once per process per coin; a failed chain read cools down before trying again.
   */
  private async ensureLaunchTrade(row: Row): Promise<void> {
    const { store, now } = this.deps;
    const venue = str(row, "venue");
    // Only MEEMS curve launches embed a first buy we can read exactly from the pool's vaults.
    if (venue !== "MEEMS") {
      return;
    }
    const mint = str(row, "mint");
    if (store.hasTrades(mint)) {
      return;
    }
    const seen = this.launchSync.get(mint);
    if (seen?.done || (seen && now() < seen.until)) {
      return;
    }
    const pending = this.launchInFlight.get(mint);
    if (pending) {
      return pending;
    }
    const work = this.backfillLaunchTrade(row, venue)
      .then(() => {
        this.launchSync.set(mint, { done: true, until: 0 });
      })
      .catch(() => {
        this.launchSync.set(mint, { done: false, until: now() + 60 });
      })
      .finally(() => {
        this.launchInFlight.delete(mint);
      });
    this.launchInFlight.set(mint, work);
    return work;
  }

  private async backfillLaunchTrade(row: Row, venue: "MEEMS" | "PUMP"): Promise<void> {
    const { store, now } = this.deps;
    const mint = str(row, "mint");
    const signature = str(row, "launch_signature");
    const tx = await deadline(this.transaction(signature), CHAIN_READ_DEADLINE_MS);
    const facts = readLaunch(tx, venue);
    if (facts.mint !== mint || facts.creator !== str(row, "creator")) {
      return;
    }
    const vault = this.deps.config.treasuryVault;
    const trade = readLaunchBuy(tx, facts, vault ? { creator: facts.creator, vault } : undefined);
    if (!trade || store.hasTrade(signature)) {
      return;
    }
    try {
      store.addTrade(
        { ...trade, signature, mint, at: tx.at, slot: tx.slot, copiedFrom: null },
        now(),
      );
    } catch (error) {
      if (error instanceof HttpError && error.status === 409) {
        return;
      }
      throw error;
    }
    this.scheduleSettlement();
  }

  /** Updates the display-only on-chain pool swap cache, at most once per TTL per coin. */
  private refreshMarketTrades(row: Row): Promise<void> {
    const { store, now } = this.deps;
    if (str(row, "venue") !== "MEEMS") {
      return Promise.resolve();
    }
    const mint = str(row, "mint");
    const at = now();
    const key = `market-index:${mint}`;
    const last = store.cached(key);
    const ttl = last?.body === "ok" ? MARKET_TTL_SECONDS : MARKET_RETRY_SECONDS;
    if (last && at - last.at < ttl) {
      return Promise.resolve();
    }
    const pending = this.marketInFlight.get(mint);
    if (pending) {
      return pending;
    }
    const work = this.indexMarketTrades(row)
      .then((complete) => store.saveCache(key, complete ? "ok" : "incomplete", now()))
      .catch(() => store.saveCache(key, "retry", now()))
      .finally(() => {
        this.marketInFlight.delete(mint);
      });
    this.marketInFlight.set(mint, work);
    return work;
  }

  /** Reads recent swaps touching a coin's quote vault directly from Solana, never from reports. */
  private async indexMarketTrades(row: Row): Promise<boolean> {
    const { store, rpc, now } = this.deps;
    const mint = str(row, "mint");
    const vaults = store.vaults(row);
    if (vaults.length === 0) {
      return true;
    }
    // Swaps stored as display-only before D24 join the ledger once, with their fee's pot share.
    store.promoteMarketTrades(
      mint,
      (side, lamports) =>
        splitCurveTrade(side === "BUY" ? lamports : grossFromSellProceeds(lamports)).survivalPart,
      now(),
    );
    const launchSignature = str(row, "launch_signature");
    const signatures = new Set<string>();
    for (const pair of vaults) {
      const result = await rpc("getSignaturesForAddress", [
        pair.quote,
        { limit: MARKET_SIGNATURE_LIMIT, commitment: "confirmed" },
      ]);
      if (!Array.isArray(result)) {
        return false;
      }
      for (const entry of result) {
        if (
          isRecord(entry) &&
          typeof entry["signature"] === "string" &&
          entry["signature"] !== launchSignature
        ) {
          signatures.add(entry["signature"]);
        }
      }
    }
    // Solana lists newest first; the ledger takes them oldest first so hold-time adds up in order.
    const fresh = [...signatures]
      .reverse()
      .filter((signature) => !store.hasTrade(signature) && !store.hasMarketTrade(signature));
    let complete = true;
    for (let start = 0; start < fresh.length; start += MARKET_TX_BATCH) {
      const batch = fresh.slice(start, start + MARKET_TX_BATCH);
      const transactions = await Promise.all(
        batch.map((signature) =>
          deadline(this.transaction(signature), MARKET_TX_DEADLINE_MS).catch((error: unknown) => {
            // A transaction that failed on Solana can never become a trade; retry every other read.
            if (!(error instanceof HttpError && error.status === 422)) {
              complete = false;
            }
            return null;
          }),
        ),
      );
      for (const [index, tx] of transactions.entries()) {
        const signature = batch[index];
        if (!tx || !signature) {
          continue;
        }
        try {
          const facts = readTrade(tx, mint, vaults);
          store.addPoolTrade({ ...facts, signature, mint, at: tx.at, slot: tx.slot }, now());
        } catch {
          // Liquidity changes, launches and unrelated instructions are not pool swaps.
        }
      }
    }
    return complete;
  }

  /** Coins launched here, with fresh chain state where Solana answers. */
  private async ownCoins(rows: readonly Row[]): Promise<Coin[]> {
    const { store, now } = this.deps;
    const [, sol] = await Promise.all([this.refreshChain(rows), this.solMicroUsd()]);
    return rows.flatMap((row) => {
      const fresh = store.coinRow(str(row, "mint"));
      return fresh ? [store.coin(fresh, now(), sol)] : [];
    });
  }

  private async findCoin(mint: string): Promise<Coin> {
    const row = this.deps.store.coinRow(mint);
    if (row && num(row, "hidden") === 0) {
      const coins = this.ownCoins([row]);
      await this.ensureLaunchTrade(row);
      const [coin] = await coins;
      if (coin) {
        return coin;
      }
    }
    throw new HttpError(404, "We do not know that coin");
  }

  private async listCoins(url: URL): Promise<Response> {
    const { store, now } = this.deps;
    const query = url.searchParams;
    const feed = pick(FEEDS, query.get("feed") ?? "HOT", "feed");
    const venueParam = query.get("venue");
    const venue = venueParam ? pick(VENUES, venueParam, "venue") : null;
    const q = text(query.get("q") ?? "", "q", 44).toLowerCase();
    const cursor = query.get("cursor") ?? "0";
    if (!/^\d{1,5}$/.test(cursor)) {
      throw new HttpError(400, "cursor is not valid");
    }
    const at = now();
    const matches = (name: string, symbol: string, mint: string): boolean =>
      q === "" ||
      name.toLowerCase().includes(q) ||
      symbol.toLowerCase().includes(q) ||
      mint.toLowerCase() === q;

    const volumes = store.dayVolumes(at);
    const own = store.coinRows().flatMap((row) => {
      const mint = str(row, "mint");
      const run = store.currentRun(mint);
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
      const inVenue = venue === null || str(row, "venue") === venue;
      return inFeed && inVenue && matches(str(row, "name"), str(row, "symbol"), mint)
        ? [entry]
        : [];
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

    // Only coins launched through MEEMS are listed. Coins from other launchpads never appear.
    const start = Number(cursor);
    const page = own.slice(start, start + PAGE);
    const ready = new Map((await this.ownCoins(page.map((e) => e.row))).map((c) => [c.mint, c]));
    return json({
      coins: page.flatMap((entry) => ready.get(entry.mint) ?? []),
      nextCursor: start + PAGE < own.length ? String(start + PAGE) : null,
    });
  }

  // Verified writes

  private async transaction(signature: string): Promise<ReturnType<typeof parseTransaction>> {
    const result = await this.deps.rpc("getTransaction", [
      signature,
      { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 1 },
    ]);
    return parseTransaction(signature, result);
  }

  /** D23: a burn the wallet signed, checked on Solana, becomes a badge. Nothing is paid for it. */
  private async recordBurn(body: Json): Promise<Response> {
    const { store } = this.deps;
    const signature = txSignature(body["signature"]);
    const tx = await this.transaction(signature);
    const burn = readBurn(tx);
    await this.findCoin(burn.mint);
    const supply = await this.deps.rpc("getTokenSupply", [burn.mint, { commitment: "confirmed" }]);
    const left =
      isRecord(supply) && isRecord(supply["value"]) ? supply["value"]["amount"] : undefined;
    if (typeof left !== "string" || !/^\d{1,30}$/.test(left)) {
      throw new HttpError(503, "Solana did not say how many of that coin exist. Try again.");
    }
    // Supply now is after the burn, so the share is of what existed just before it.
    const before = BigInt(left) + burn.tokens;
    const shareBps = Number((burn.tokens * 10_000n) / before);
    const added = store.addBurn({ signature, ...burn, shareBps, at: tx.at });
    return json(
      { added, badge: store.badges(burn.wallet).find((b) => b.mint === burn.mint) ?? null },
      added ? 201 : 200,
    );
  }

  private async registerCoin(body: Json, origin: string): Promise<Response> {
    const { store, config, now } = this.deps;
    const signature = txSignature(body["signature"]);
    const venue = pick(["MEEMS", "PUMP"], String(body["venue"]), "venue");
    if (venue === "MEEMS" && !config.launchesOpen) {
      throw new HttpError(503, "Launches are not open yet");
    }
    const tx = await this.transaction(signature);
    const facts = readLaunch(tx, venue);
    if (body["mint"] !== facts.mint) {
      throw new HttpError(422, "That transaction created a different coin");
    }
    const { dbcConfigs } = config;
    const tier =
      facts.config === null
        ? null
        : facts.config === dbcConfigs.QUICK
          ? "QUICK"
          : facts.config === dbcConfigs.STANDARD
            ? "STANDARD"
            : facts.config === dbcConfigs.HIGH ||
                (config.hook !== null && facts.config === config.hook.config)
              ? "HIGH"
              : null;
    if (venue === "MEEMS" && tier === null) {
      throw new HttpError(422, "That coin does not use a MEEMS curve");
    }
    const uri = URL.canParse(facts.uri) ? new URL(facts.uri) : null;
    const hash = /^\/api\/metadata\/([0-9a-f]{64})$/.exec(uri?.pathname ?? "")?.[1];
    const metadata = uri?.origin === origin && hash ? store.metadata(hash) : null;
    const published: unknown = metadata ? JSON.parse(metadata.body) : null;
    if (
      !metadata ||
      !isRecord(published) ||
      published["name"] !== facts.name ||
      published["symbol"] !== facts.symbol
    ) {
      throw new HttpError(422, "The coin's on-chain metadata was not made here");
    }
    // The creator signed the metadata's hash on-chain. Nothing about the terms is taken from whoever
    // happens to register the coin.
    const { runTier } = metadata;
    const terms = isRecord(published["meems"]) ? published["meems"] : {};
    const creatorShareBps = terms["creatorShareBps"];
    if (venue === "MEEMS" && !isRunTier(runTier)) {
      throw new HttpError(400, `runTier must be one of ${Object.keys(RUN_SECONDS).join(", ")}`);
    }
    // D21: a coin on the hooked config must name our hook, and its expiry must be its run's end.
    const runSeconds = venue === "MEEMS" && isRunTier(runTier) ? RUN_SECONDS[runTier] : null;
    const onHookedConfig = config.hook !== null && facts.config === config.hook.config;
    if (onHookedConfig || facts.hook) {
      if (!config.hook || !facts.hook || facts.hook.program !== config.hook.program) {
        throw new HttpError(422, "That coin does not use the MEEMS expiry hook");
      }
      const planned = tx.at + (runSeconds ?? 0);
      if (runSeconds === null || Math.abs(facts.hook.expiresAt - planned) > EXPIRY_SLACK_SECONDS) {
        throw new HttpError(422, "That coin's stop time is not the end of its run");
      }
    }
    const vault = config.treasuryVault;
    const launchTrade =
      venue === "MEEMS"
        ? readLaunchBuy(tx, facts, vault ? { creator: facts.creator, vault } : undefined)
        : null;
    store.addCoin({
      facts,
      venue,
      tier,
      meem: metadata.meem,
      signature,
      at: tx.at,
      // A hooked coin's run ends exactly when the chain stops it.
      runSeconds: facts.hook ? facts.hook.expiresAt - tx.at : runSeconds,
      creatorShareBps: isCreatorShare(creatorShareBps)
        ? creatorShareBps
        : DEFAULT_CREATOR_SHARE_BPS,
      // A draft made with someone's agent key only names the agent when that same wallet launched it.
      agent:
        typeof terms["agent"] === "string" &&
        (terms["agentFor"] === undefined || terms["agentFor"] === facts.creator)
          ? terms["agent"]
          : null,
    });
    if (launchTrade) {
      store.addTrade(
        { ...launchTrade, signature, mint: facts.mint, at: tx.at, slot: tx.slot, copiedFrom: null },
        now(),
      );
    }
    // We already read this launch transaction; no need to backfill it again on the response.
    this.launchSync.set(facts.mint, { done: true, until: 0 });
    this.deps.push.launched(facts.mint, facts.creator, now());
    this.scheduleSettlement();
    return json({ coin: await this.findCoin(facts.mint) }, 201);
  }

  private async recordTrade(body: Json): Promise<Response> {
    const { store, now } = this.deps;
    const signature = txSignature(body["signature"]);
    const copied = body["copiedFrom"] ?? null;
    const copiedFrom = copied === null ? null : txSignature(copied, "copiedFrom");
    if (store.hasTrade(signature)) {
      throw new HttpError(409, "That trade is already recorded");
    }
    const tx = await this.transaction(signature);
    const tracked = touchedMints(tx).flatMap((mint): Row[] => {
      const row = store.coinRow(mint);
      return row ? [row] : [];
    });
    const [coin] = tracked;
    if (!coin || tracked.length > 1) {
      throw new HttpError(422, "That transaction does not trade exactly one coin launched here");
    }
    const mint = str(coin, "mint");
    const vault = this.deps.config.treasuryVault;
    const payees = vault ? { creator: str(coin, "creator"), vault } : undefined;
    let facts: ReturnType<typeof readTrade>;
    try {
      facts = readTrade(tx, mint, store.vaults(coin), payees);
    } catch (error) {
      // The coin may have graduated into a pool we have not seen yet.
      const missedPool = str(coin, "venue") === "MEEMS" && num(coin, "graduated") === 0;
      if (!missedPool || !(await this.refreshChain([coin], true))) {
        throw error;
      }
      facts = readTrade(tx, mint, store.vaults(store.coinRow(mint) ?? coin), payees);
    }
    store.addTrade({ ...facts, signature, mint, at: tx.at, slot: tx.slot, copiedFrom }, now());
    if (facts.side === "BUY") {
      this.deps.push.bought(mint, str(coin, "creator"), facts.wallet, now());
      this.scheduleSettlement();
    }
    return json({ trade: store.trades({ signature })[0] ?? null }, 201);
  }

  private async recordRestream(body: Json): Promise<Response> {
    const { store, config, now } = this.deps;
    const signature = txSignature(body["signature"]);
    const vault = config.treasuryVault;
    if (!vault) {
      throw new HttpError(503, "Restreams are not open yet");
    }
    const tx = await this.transaction(signature);
    const intent = readRestreamIntent(tx);
    const coin = store.coinRow(intent.mint);
    if (!coin || str(coin, "venue") !== "MEEMS") {
      throw new HttpError(404, "That restream is for a coin MEEMS does not run");
    }
    // D21: the expiry hook stops a coin for good. MEEMS coins on Token-2022 are the hooked ones.
    const mint = await this.deps.rpc("getAccountInfo", [
      intent.mint,
      { encoding: "base64", commitment: "confirmed" },
    ]);
    const value = isRecord(mint) ? mint["value"] : null;
    if (isRecord(value) && value["owner"] === TOKEN_2022) {
      throw new HttpError(
        422,
        "This coin stopped trading for good at zero. It cannot be restreamed.",
      );
    }
    const paid = readRestreamPayment(tx, intent.run, str(coin, "creator"), vault);
    store.addRestream({
      signature,
      mint: intent.mint,
      run: intent.run,
      seconds: intent.seconds,
      payer: paid.payer,
      price: paid.price,
      survival: paid.survivalLamports,
      paidAt: tx.at,
      now: now(),
    });
    this.scheduleSettlement();
    return json({ coin: await this.findCoin(intent.mint) }, 201);
  }

  // Settling runs

  private scheduleSettlement(retrySeconds = 0): void {
    const { store, push, now } = this.deps;
    const settle = store.nextSettlement();
    const times = [
      settle === null ? null : Math.max(settle, now() + retrySeconds),
      push.nextWake(now()),
    ].filter((time) => time !== null);
    if (times.length > 0) {
      this.deps.wakeAt(Math.min(...times));
    }
  }

  /** Trading closes at zero (D17). Coins from other launchpads have no clock here. */
  assertTradable(mints: readonly string[]): void {
    for (const mint of mints) {
      const run = this.deps.store.currentRun(mint);
      if (run && this.deps.now() >= run.endsAt) {
        throw new HttpError(410, "Trading closed at zero.");
      }
    }
  }

  /** Closes finished runs. A run whose balances cannot be read stays open and is tried again. */
  async settleDueRuns(): Promise<void> {
    const { store, rpc, now, push } = this.deps;
    push.endingSoon(now());
    let retry = 0;
    for (const { mint, run } of store.dueRuns(now())) {
      try {
        const plan = store.planSettlement(mint, run, now());
        const balances = await this.balances(rpc, mint, plan.expected);
        if (!store.settleRun(plan, balances, now())) {
          retry = 5;
        } else {
          push.runSettled(mint, run, now());
        }
      } catch {
        retry = 60;
      }
    }
    await push.drain(now());
    this.scheduleSettlement(retry);
  }

  private async balances(
    rpc: SolanaRpc,
    mint: string,
    expected: ReadonlyMap<string, bigint>,
  ): Promise<Map<string, bigint>> {
    const wallets = [...expected.keys()];
    // Hooked coins keep balances under Token-2022. Looking in the wrong place would cost one more
    // request per holder, past what a Worker may make.
    const found = await rpc("getAccountInfo", [
      mint,
      { encoding: "base64", commitment: "confirmed" },
    ]);
    const account = isRecord(found) ? found["value"] : null;
    const program = isRecord(account) && account["owner"] === TOKEN_2022 ? TOKEN_2022 : undefined;
    const accounts = await readAccounts(
      rpc,
      await Promise.all(wallets.map((wallet) => associatedTokenAddress(wallet, mint, program))),
      "jsonParsed",
    );
    const balances = new Map<string, bigint>();
    for (const [i, wallet] of wallets.entries()) {
      let amount = parsedTokenAmount(accounts[i] ?? null);
      if (amount < (expected.get(wallet) ?? 0n)) {
        // They may hold it in another token account.
        const result = await rpc("getTokenAccountsByOwner", [
          wallet,
          { mint },
          { encoding: "jsonParsed", commitment: "confirmed" },
        ]);
        const value = isRecord(result) ? result["value"] : null;
        if (!Array.isArray(value)) {
          throw new Error("Balances were not readable");
        }
        amount = value.reduce<bigint>(
          (sum, entry: unknown) =>
            isRecord(entry) && isRecord(entry["account"])
              ? sum + parsedTokenAmount(entry["account"])
              : sum,
          0n,
        );
      }
      balances.set(wallet, amount);
    }
    return balances;
  }

  // Media and metadata

  /**
   * A pasted link becomes a meem with the post's own picture. When a site won't give us one, the meem
   * comes back without it and the page asks the person for a screenshot.
   */
  private async resolveMeem(body: Json, ownHost: string): Promise<Meem> {
    return (await this.resolvePost(body, ownHost)).meem;
  }

  /** The meem, plus who wrote it when the site says, with their picture copied to our storage. */
  private async resolvePost(
    body: Json,
    ownHost: string,
  ): Promise<{ meem: Meem; author: { avatarUrl: string | null; verified: boolean } | null }> {
    const { fetcher } = this.deps;
    const raw = text(body["url"], "url", 500, 8);
    const post = xPostUrl(raw);
    const found = post
      ? await findPost(post, fetcher)
      : ((await findEmbed(assertPublicUrl(raw, ownHost).href, fetcher)) ??
        (await this.readLink(raw, ownHost)));
    if ("mediaUrl" in found) {
      return { meem: found, author: null };
    }
    const { pictureUrl } = found;
    const author = found.author
      ? {
          avatarUrl: await this.keepPicture(found.author.pictureUrl),
          verified: found.author.verified,
        }
      : null;
    const get = (): Promise<Image | null> =>
      pictureUrl
        ? fetchImage(pictureUrl, ownHost, fetcher).catch(() => null)
        : Promise.resolve(null);
    // One more try, because picture servers drop the odd request.
    const picture = (await get()) ?? (await get());
    return { meem: picture ? await this.keepImage(found.meem, picture) : found.meem, author };
  }

  /** A link is either a picture itself or a page that may name one. */
  private async readLink(raw: string, ownHost: string): Promise<Meem | Found> {
    const accept = "text/html,image/png,image/jpeg,image/gif,image/webp";
    const page = await fetchPublic(raw, ownHost, this.deps.fetcher, accept).catch(() => null);
    const link = httpsUrl(raw, "url");
    if (!page) {
      return linkMeem(link);
    }
    const type = imageType(page.bytes);
    if (type) {
      return this.keepImage(linkMeem(link), { bytes: page.bytes, type });
    }
    const found = readPage(new TextDecoder().decode(page.bytes), page.url);
    return { ...found, meem: { ...found.meem, sourceUrl: link } };
  }

  private async keepImage(meem: Meem, image: Image): Promise<Meem> {
    const { store, now } = this.deps;
    const hash = await sha256Hex(image.bytes);
    store.addMedia(hash, image.type, image.bytes.buffer, now());
    if (!store.hasMedia(hash)) {
      throw new HttpError(451, "That image was taken down");
    }
    return {
      ...meem,
      text: withoutPhotoLink(meem.text),
      kind: image.type === "image/gif" ? "GIF" : "IMAGE",
      mediaUrl: `/api/media/${hash}`,
    };
  }

  private hasMedia(hash: string): boolean {
    return this.media.has(hash) || this.deps.store.hasMedia(hash);
  }

  private mediaMime(hash: string): string | null {
    return this.media.meta(hash)?.mime ?? this.deps.store.media(hash)?.type ?? null;
  }

  private async upload(request: Request): Promise<Response> {
    const { store, now } = this.deps;
    const parsed = await readMediaUpload(request);
    const header = (name: string): string | null => request.headers.get(`x-meems-${name}`);
    const rawPayload = header("payload");
    let signedPayload: Record<string, unknown> = { sha256: parsed.id };
    if (rawPayload !== null) {
      const decoded = parseJson(rawPayload);
      if (
        !isRecord(decoded) ||
        typeof decoded["type"] !== "string" ||
        decoded["size"] !== parsed.size
      ) {
        throw new HttpError(400, "Signed upload payload does not match the file");
      }
      signedPayload = { type: decoded["type"], size: parsed.size };
    }
    const { wallet, nonce } = await verifySigned(
      "upload",
      {
        wallet: header("wallet"),
        issuedAt: Number(header("issued-at") ?? Number.NaN),
        nonce: header("nonce"),
        signature: header("signature"),
      },
      signedPayload,
      now(),
    );
    store.spendNonce(wallet, nonce, now());
    this.limit(`upload:${wallet}`, 30, 86_400);
    this.media.put(
      {
        id: parsed.id,
        mime: parsed.mime,
        size: parsed.size,
        chunkSize: MEDIA_CHUNK_BYTES,
        chunkCount: parsed.chunks.length,
        at: now(),
      },
      parsed.chunks,
    );
    if (!this.media.has(parsed.id)) {
      throw new HttpError(451, "That media was taken down");
    }
    return json({ url: `/api/media/${parsed.id}` }, 201);
  }

  private serveMedia(hash: string, rangeHeader: string | null): Response {
    if (!HASH.test(hash)) {
      throw new HttpError(404, "No such media");
    }
    const chunked = serveMediaResponse(this.media, hash, rangeHeader);
    if (chunked) {
      return chunked;
    }
    const legacy = this.deps.store.media(hash);
    if (legacy) {
      return serveBytesResponse(legacy.bytes, legacy.type, rangeHeader);
    }
    throw new HttpError(404, "No such media");
  }

  private async createMetadata(body: Json, origin: string): Promise<Response> {
    const { store, now } = this.deps;
    const name = text(body["name"], "name", 32, 1);
    const symbol = text(body["symbol"], "symbol", 10, 1);
    const meem = readMeem(body["meem"], (hash) => this.hasMedia(hash));
    const links = socialLinks(body, meem);
    const runTier = body["runTier"] ?? null;
    if (runTier !== null && !isRunTier(runTier)) {
      throw new HttpError(400, `runTier must be one of ${Object.keys(RUN_SECONDS).join(", ")}`);
    }
    const creatorShareBps = body["creatorShareBps"] ?? DEFAULT_CREATOR_SHARE_BPS;
    if (!isCreatorShare(creatorShareBps)) {
      throw new HttpError(400, "creatorShareBps must be 0 to 4000 in steps of 200");
    }
    // Looked up here, so nobody can claim an agent made something it didn't.
    const draftId = optionalText(body["draft"], "draft", 64);
    const draft = draftId ? store.draft(draftId, now()) : null;
    const agent = draft?.agent ?? null;
    const image = meem.mediaUrl === null ? null : `${origin}${meem.mediaUrl}`;
    const mediaMime = meem.mediaUrl === null ? null : this.mediaMime(meem.mediaUrl.slice(-64));
    const metadata = JSON.stringify({
      name,
      symbol,
      description: meem.text ?? "",
      ...(image ? { image } : {}),
      external_url: links.website ?? origin,
      ...links,
      createdOn: origin,
      properties: { files: image && mediaMime ? [{ uri: image, type: mediaMime }] : [] },
      meems: {
        meem,
        runTier,
        creatorShareBps,
        ...(agent ? { agent } : {}),
        ...(draft?.owner ? { agentFor: draft.owner } : {}),
      },
    });
    const hash = await sha256Hex(metadata);
    store.addMetadata(hash, metadata, meem, runTier, now());
    return json({ uri: `${origin}/api/metadata/${hash}` }, 201);
  }

  // Operator

  private async admin(request: Request, action: string | undefined, ip: string): Promise<Response> {
    const { store, adminToken } = this.deps;
    this.limit(`admin:${ip}`, 30, 60);
    const given = /^Bearer (.{16,256})$/.exec(request.headers.get("authorization") ?? "")?.[1];
    if (!adminToken || !given || !(await sameSecret(given, adminToken))) {
      throw new HttpError(404, "Not found");
    }
    const { ops, now } = this.deps;
    if (ops && request.method === "GET" && action === "report") {
      return json(ops.report(now()));
    }
    if (ops && request.method === "POST" && action === "paid") {
      const body = await readJson(request, 1_024);
      const { run } = body;
      if (typeof run !== "number" || !Number.isSafeInteger(run) || run < 1) {
        throw new HttpError(400, "run must be a whole number");
      }
      ops.markPaid(
        { mint: address(body["mint"], "mint"), run, wallet: address(body["wallet"], "wallet") },
        txSignature(body["signature"]),
        now(),
      );
      return json({ paid: true });
    }
    if (request.method === "GET" && action === "whitelist") {
      return json({ wallets: store.whitelist() });
    }
    if (request.method === "GET" && action === "ambassadors") {
      return json({ applications: store.ambassadors() });
    }
    if (request.method === "GET" && action === "queue") {
      return json(store.operatorQueue());
    }
    if (request.method === "POST" && action === "hide") {
      const body = await readJson(request, 1_024);
      const kind = pick(["coin", "media", "comment"], String(body["kind"]), "kind");
      if (typeof body["hidden"] !== "boolean") {
        throw new HttpError(400, "hidden must be true or false");
      }
      const target = text(body["id"], "id", 64, 1);
      if (kind !== "media" || !this.media.setHidden(target, body["hidden"])) {
        store.setHidden(kind, target, body["hidden"]);
      }
      return json({ hidden: body["hidden"] });
    }
    throw new HttpError(404, "Not found");
  }
}

function decodePart(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    throw new HttpError(400, "That address is not valid");
  }
}
