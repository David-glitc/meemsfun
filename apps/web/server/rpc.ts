/** Solana JSON-RPC: the browser proxy with an allow-list, and the Worker's own reads. */
import { HttpError, isAddress, isRecord, type Json, json, parseJson, readBytes } from "./http.ts";

type Check = (value: unknown) => boolean;

const COMMITMENTS = ["processed", "confirmed", "finalized"];
const ENCODINGS = ["base58", "base64", "base64+zstd", "jsonParsed", "json"];
const oneOf =
  (options: readonly string[]): Check =>
  (v) =>
    typeof v === "string" && options.includes(v);
const isCount: Check = (v) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isFlag: Check = (v) => typeof v === "boolean";
const isBase64 =
  (max: number): Check =>
  (v) =>
    typeof v === "string" && v.length > 0 && v.length <= max && /^[\w+/]+={0,2}$/.test(v);
const isTxSignature: Check = (v) =>
  typeof v === "string" && /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(v);
const listOf =
  (check: Check, max: number): Check =>
  (v) =>
    Array.isArray(v) && v.length <= max && v.every(check);
const shape =
  (fields: Readonly<Record<string, Check>>): Check =>
  (v) =>
    isRecord(v) &&
    Object.entries(v).every(([key, value]) => {
      const check = Object.hasOwn(fields, key) ? fields[key] : undefined;
      return value === null || value === undefined || check?.(value) === true;
    });

const options = shape({
  commitment: oneOf(COMMITMENTS),
  preflightCommitment: oneOf(COMMITMENTS),
  encoding: oneOf(ENCODINGS),
  minContextSlot: isCount,
  maxRetries: isCount,
  skipPreflight: isFlag,
  sigVerify: isFlag,
  replaceRecentBlockhash: isFlag,
  innerInstructions: isFlag,
  searchTransactionHistory: isFlag,
  maxSupportedTransactionVersion: isCount,
  epoch: isCount,
  dataSlice: shape({ offset: isCount, length: isCount }),
  accounts: shape({ encoding: oneOf(ENCODINGS), addresses: listOf(isAddress, 20) }),
});

type MethodRule = {
  readonly params: readonly Check[];
  /** How many leading params must be present. */
  readonly required: number;
};

const isAccountFilter: Check = (v) =>
  isRecord(v) && Object.keys(v).length === 1 && (isAddress(v["mint"]) || isAddress(v["programId"]));

/** Solana transactions are at most 4,096 bytes since version 1. */
const isTransaction = isBase64(5_464);

const METHODS: Readonly<Record<string, MethodRule>> = {
  getAccountInfo: { params: [isAddress, options], required: 1 },
  getBalance: { params: [isAddress, options], required: 1 },
  getBlockHeight: { params: [options], required: 0 },
  getBlockTime: { params: [isCount], required: 1 },
  getEpochInfo: { params: [options], required: 0 },
  getFeeForMessage: { params: [isTransaction, options], required: 1 },
  getLatestBlockhash: { params: [options], required: 0 },
  getMinimumBalanceForRentExemption: { params: [isCount, options], required: 1 },
  getMultipleAccounts: { params: [listOf(isAddress, 100), options], required: 1 },
  getRecentPrioritizationFees: { params: [listOf(isAddress, 128)], required: 0 },
  getSignatureStatuses: { params: [listOf(isTxSignature, 50), options], required: 1 },
  getSlot: { params: [options], required: 0 },
  getTokenAccountBalance: { params: [isAddress, options], required: 1 },
  getTokenAccountsByOwner: { params: [isAddress, isAccountFilter, options], required: 2 },
  getTransaction: { params: [isTxSignature, options], required: 1 },
  sendTransaction: { params: [isTransaction, options], required: 1 },
  simulateTransaction: { params: [isTransaction, options], required: 1 },
};

/** Returns the call to forward, or throws when the method or its params are not allowed. */
export function checkRpcCall(call: unknown): Json {
  const method = isRecord(call) ? call["method"] : null;
  if (!isRecord(call) || typeof method !== "string") {
    throw new HttpError(400, "Not a JSON-RPC request");
  }
  const rule = Object.hasOwn(METHODS, method) ? METHODS[method] : undefined;
  if (!rule) {
    throw new HttpError(403, `The method ${method.slice(0, 40)} is not available here`);
  }
  const id = call["id"] ?? null;
  const params: unknown = call["params"] ?? [];
  const shapeOk =
    Array.isArray(params) &&
    params.length >= rule.required &&
    params.length <= rule.params.length &&
    params.every((p: unknown, i) => (p === null && i >= rule.required) || rule.params[i]?.(p));
  if (!shapeOk) {
    throw new HttpError(400, `Those params are not valid for ${method}`);
  }
  if (id !== null && typeof id !== "number" && !(typeof id === "string" && id.length <= 64)) {
    throw new HttpError(400, "The JSON-RPC id is not valid");
  }
  return { jsonrpc: "2.0", id, method, params };
}

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

// 401 and 403 too: a public endpoint that blocks Cloudflare's addresses says so with those.
const RETRY = new Set([401, 403, 429, 502, 503, 504]);
const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Posts one unchanged body, trying again on busy answers. The same signed bytes are idempotent. */
async function post(
  fetcher: Fetch,
  urls: readonly string[],
  body: string,
  attempts: number,
  timeoutMs = 15_000,
): Promise<Response | null> {
  let last: Response | null = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const url = urls[attempt % urls.length];
    if (!url) {
      break;
    }
    if (attempt > 0) {
      await pause(200 * 2 ** (attempt - 1));
    }
    try {
      last = await fetcher(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!RETRY.has(last.status)) {
        return last;
      }
      if (attempt < attempts - 1) {
        await last.body?.cancel();
      }
    } catch {
      last = null;
    }
  }
  return last;
}

export async function proxyRpc(
  request: Request,
  urls: readonly string[],
  fetcher: Fetch,
): Promise<Response> {
  const body = parseJson(new TextDecoder().decode(await readBytes(request, 65_536)));
  if (Array.isArray(body) && (body.length === 0 || body.length > 10)) {
    throw new HttpError(400, "A batch can hold 1 to 10 calls");
  }
  const calls = Array.isArray(body) ? body.map(checkRpcCall) : checkRpcCall(body);
  const sending = (Array.isArray(calls) ? calls : [calls]).some(
    (call) => isRecord(call) && call["method"] === "sendTransaction",
  );
  if (!sending) {
    // Reads go to every endpoint at once and take the first real answer, so one provider that
    // blocks us or rate-limits inside a 200 cannot leave balances blank.
    const data = await raceRpc(urls, fetcher, JSON.stringify(calls), 4_000, (reply) => {
      if (!answered(reply)) {
        throw new Error("Solana sent an error instead of an answer");
      }
      return reply;
    }).catch(() => {
      throw new HttpError(502, "Solana is not answering. Try again.");
    });
    return new Response(JSON.stringify(data), {
      headers: { "content-type": "application/json", "cache-control": "no-store" },
    });
  }
  const reply = await post(fetcher, urls, JSON.stringify(calls), 3);
  if (!reply) {
    throw new HttpError(502, "Solana is not answering. Try again.");
  }
  if (!reply.headers.get("content-type")?.includes("json")) {
    await reply.body?.cancel();
    return json(
      { error: `Solana answered ${reply.status}. Try again.` },
      reply.ok ? 502 : reply.status,
    );
  }
  return new Response(reply.body, {
    status: reply.status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

/** A JSON-RPC reply, or every reply of a batch, that carries a result rather than an error. */
function answered(reply: unknown): boolean {
  const one = (entry: unknown): boolean => isRecord(entry) && "result" in entry;
  return Array.isArray(reply) ? reply.length > 0 && reply.every(one) : one(reply);
}

/** The Worker's own reads. Throws 503 when Solana does not answer, so callers never guess. */
export type SolanaRpc = (method: string, params: readonly unknown[]) => Promise<unknown>;

const ACCOUNT_BATCH = 25;
const RPC_TIMEOUT_MS = 2_000;
const RPC_ROUNDS = 2;
const RPC_RETRY_PAUSE_MS = 120;
const BUSY = "Solana is busy and did not answer. Try again in a moment.";

function rpcResult(data: unknown): unknown {
  if (!isRecord(data) || !("result" in data)) {
    throw new Error("Solana returned an RPC error");
  }
  return data["result"];
}

/**
 * Takes the first valid answer across the configured RPCs. Requests run in parallel, so one
 * endpoint stalling or returning a rate-limit error inside HTTP 200 cannot hold up a page.
 */
async function raceRpc<T>(
  urls: readonly string[],
  fetcher: Fetch,
  body: string,
  timeoutMs: number,
  read: (data: unknown) => T,
): Promise<T> {
  const targets = [...new Set(urls.filter((url) => url.length > 0))];
  if (targets.length === 0) {
    throw new HttpError(503, BUSY);
  }
  for (let round = 0; round < RPC_ROUNDS; round += 1) {
    if (round > 0) {
      await pause(RPC_RETRY_PAUSE_MS);
    }
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    try {
      const attempts = targets.map(async (url) => {
        const reply = await fetcher(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body,
          signal: abort.signal,
        });
        if (!reply.ok) {
          await reply.body?.cancel();
          throw new Error(`Solana answered ${reply.status}`);
        }
        const data: unknown = await reply.json().catch(() => null);
        return read(data);
      });
      return await Promise.any(attempts);
    } catch {
      // Every endpoint failed this round; retry once after a short pause.
    } finally {
      clearTimeout(timer);
      abort.abort();
    }
  }
  throw new HttpError(503, BUSY);
}

/** One account through getAccountInfo, valid for missing accounts as well as present ones. */
async function readOneAccount(
  urls: readonly string[],
  fetcher: Fetch,
  address: string,
  options: unknown,
): Promise<unknown> {
  const body = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "getAccountInfo",
    params: [address, options],
  });
  return raceRpc(urls, fetcher, body, RPC_TIMEOUT_MS, (data) => {
    const result = rpcResult(data);
    if (!isRecord(result) || !("value" in result)) {
      throw new Error("Solana sent an incomplete account");
    }
    return isRecord(result["value"]) ? result["value"] : null;
  });
}

function parseAccountBatch(
  data: unknown,
  size: number,
): { readonly context: unknown; readonly values: readonly unknown[] } {
  if (!Array.isArray(data) || data.length !== size) {
    throw new Error("Solana sent an incomplete batch");
  }
  const byId = new Map<number, unknown>();
  for (const item of data) {
    if (isRecord(item) && typeof item["id"] === "number") {
      byId.set(item["id"], item);
    }
  }
  const values: unknown[] = [];
  let context: unknown = null;
  for (let index = 0; index < size; index += 1) {
    const item = byId.get(index + 1);
    const result = isRecord(item) && "result" in item ? item["result"] : null;
    if (!isRecord(result)) {
      throw new Error("Solana sent an incomplete batch");
    }
    if (index === 0) {
      context = result["context"] ?? null;
    }
    values.push(isRecord(result["value"]) ? result["value"] : null);
  }
  return { context, values };
}

/**
 * Public RPCs rate-limit getMultipleAccounts and batched calls much more aggressively than a
 * single getAccountInfo. Ask for the same accounts as bounded batches of getAccountInfo calls,
 * turn small reads straight into single requests, and fall back to singles if batching is busy.
 */
async function readAccountBatch(
  urls: readonly string[],
  fetcher: Fetch,
  addresses: readonly string[],
  options: unknown,
): Promise<unknown> {
  if (addresses.length === 0) {
    return { context: { slot: 0 }, value: [] };
  }
  const accountOptions = options ?? { encoding: "base64", commitment: "confirmed" };
  if (addresses.length <= 2) {
    const value = await Promise.all(
      addresses.map((account) => readOneAccount(urls, fetcher, account, accountOptions)),
    );
    return { context: null, value };
  }
  const value: unknown[] = [];
  let context: unknown = null;
  for (let start = 0; start < addresses.length; start += ACCOUNT_BATCH) {
    const chunk = addresses.slice(start, start + ACCOUNT_BATCH);
    const calls = chunk.map((account, index) => ({
      jsonrpc: "2.0",
      id: index + 1,
      method: "getAccountInfo",
      params: [account, accountOptions],
    }));
    let batch: { readonly context: unknown; readonly values: readonly unknown[] } | null = null;
    try {
      batch = await raceRpc(urls, fetcher, JSON.stringify(calls), 1_200, (data) =>
        parseAccountBatch(data, chunk.length),
      );
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 503) {
        throw error;
      }
    }
    if (batch) {
      if (context === null) {
        context = batch.context;
      }
      value.push(...batch.values);
      continue;
    }
    // A public RPC may reject every batch. Single account reads still answer.
    for (let index = 0; index < chunk.length; index += 4) {
      const group = chunk.slice(index, index + 4);
      const accounts = await Promise.all(
        group.map((account) => readOneAccount(urls, fetcher, account, accountOptions)),
      );
      value.push(...accounts);
    }
  }
  return { context, value };
}

export function solanaRpc(urls: readonly string[], fetcher: Fetch): SolanaRpc {
  return async (method, params) => {
    if (
      method === "getMultipleAccounts" &&
      Array.isArray(params[0]) &&
      params[0].every((value): value is string => typeof value === "string")
    ) {
      return readAccountBatch(urls, fetcher, params[0], params[1]);
    }
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
    return raceRpc(urls, fetcher, body, RPC_TIMEOUT_MS, rpcResult);
  };
}

export async function readAccounts(
  rpc: SolanaRpc,
  addresses: readonly string[],
  encoding: "base64" | "jsonParsed",
): Promise<(Json | null)[]> {
  const out: (Json | null)[] = [];
  for (let i = 0; i < addresses.length; i += 100) {
    const batch = addresses.slice(i, i + 100);
    const result = await rpc("getMultipleAccounts", [batch, { encoding, commitment: "confirmed" }]);
    const value = isRecord(result) ? result["value"] : null;
    if (!Array.isArray(value) || value.length !== batch.length) {
      throw new HttpError(503, "Solana sent an incomplete answer. Try again in a moment.");
    }
    out.push(...value.map((v: unknown) => (isRecord(v) ? v : null)));
  }
  return out;
}

/** Token amount in a jsonParsed account or `{ account }` entry. Missing accounts hold zero. */
export function parsedTokenAmount(account: Json | null): bigint {
  const data = account?.["data"];
  const parsed = isRecord(data) ? data["parsed"] : null;
  const info = isRecord(parsed) ? parsed["info"] : null;
  const amount =
    isRecord(info) && isRecord(info["tokenAmount"]) ? info["tokenAmount"]["amount"] : null;
  return typeof amount === "string" && /^\d+$/.test(amount) ? BigInt(amount) : 0n;
}
