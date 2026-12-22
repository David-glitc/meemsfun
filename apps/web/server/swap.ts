/**
 * Jupiter swaps for coins from other launchpads. api.jup.ag serves requests without a key at a low
 * shared rate; JUPITER_API_KEY raises it. The platform fee is only requested when the treasury
 * has a wrapped SOL account to receive it, so a quote never shows a fee that is not charged.
 */
import { EXTERNAL_SWAP_FEE_BPS } from "@meems/protocol/launchpad";
import type { Config } from "./env.ts";
import { address, HttpError, isRecord, type Json, json, readJson } from "./http.ts";
import { WSOL } from "./keys.ts";
import type { Fetch } from "./rpc.ts";

const JUPITER = "https://api.jup.ag/swap/v1";

export type SwapDeps = {
  readonly config: Config;
  readonly apiKey: string | undefined;
  readonly fetcher: Fetch;
};

/** Only buys with SOL carry a fee: our account holds SOL, and MEEMS charges nothing on a sale. */
function feeBps(config: Config, inputMint: string): number {
  return config.swapFeeAccount !== null && inputMint === WSOL ? Number(EXTERNAL_SWAP_FEE_BPS) : 0;
}

async function jupiter(deps: SwapDeps, path: string, init: RequestInit): Promise<Json> {
  if (!deps.config.externalTradingOpen) {
    throw new HttpError(503, "Swaps of other launchpads' coins only run on mainnet");
  }
  const headers = new Headers(init.headers);
  headers.set("accept", "application/json");
  if (deps.apiKey) {
    headers.set("x-api-key", deps.apiKey);
  }
  const reply = await deps
    .fetcher(`${JUPITER}${path}`, { ...init, headers, signal: AbortSignal.timeout(15_000) })
    .catch(() => null);
  if (!reply) {
    throw new HttpError(502, "Jupiter is not answering. Try again.");
  }
  const body: unknown = await reply.json().catch(() => null);
  if (reply.status === 429) {
    throw new HttpError(429, "Jupiter is busy. Try again in a few seconds.");
  }
  if (!reply.ok || !isRecord(body)) {
    const reason = isRecord(body) && typeof body["error"] === "string" ? body["error"] : null;
    const status = reply.status >= 400 && reply.status < 500 ? 400 : 502;
    throw new HttpError(status, reason?.slice(0, 200) ?? "Jupiter could not price this swap");
  }
  return body;
}

export async function swapQuote(request: Request, deps: SwapDeps): Promise<Response> {
  const body = await readJson(request, 2_048);
  const inputMint = address(body["inputMint"], "inputMint");
  const outputMint = address(body["outputMint"], "outputMint");
  const { amount } = body;
  const slippageBps = body["slippageBps"] ?? 100;
  if (typeof amount !== "string" || !/^[1-9]\d{0,19}$/.test(amount)) {
    throw new HttpError(400, "amount must be a positive whole number as text");
  }
  if (
    typeof slippageBps !== "number" ||
    !Number.isInteger(slippageBps) ||
    slippageBps < 1 ||
    slippageBps > 2_500
  ) {
    throw new HttpError(400, "slippageBps must be 1 to 2500");
  }
  const query = new URLSearchParams({
    inputMint,
    outputMint,
    amount,
    slippageBps: String(slippageBps),
  });
  const fee = feeBps(deps.config, inputMint);
  if (fee > 0) {
    query.set("platformFeeBps", String(fee));
  }
  return json(await jupiter(deps, `/quote?${query}`, { method: "GET" }));
}

export async function swapBuild(request: Request, deps: SwapDeps): Promise<Response> {
  const body = await readJson(request, 65_536);
  const userPublicKey = address(body["userPublicKey"], "userPublicKey");
  const quote = body["quoteResponse"];
  if (!isRecord(quote)) {
    throw new HttpError(400, "quoteResponse is required");
  }
  const fee = feeBps(deps.config, address(quote["inputMint"], "quoteResponse.inputMint"));
  // The same ceilings as our own transactions (lib/solana/send.ts).
  const fast = body["speed"] === "FAST";
  const { platformFee } = quote;
  const quoted = isRecord(platformFee) ? platformFee["feeBps"] : 0;
  if (quoted !== fee) {
    throw new HttpError(409, "The fee changed since this quote. Get a new quote.");
  }
  const built = await jupiter(deps, "/swap", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      quoteResponse: quote,
      userPublicKey,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: {
        priorityLevelWithMaxLamports: {
          maxLamports: fast ? 5_000_000 : 1_000_000,
          priorityLevel: fast ? "veryHigh" : "high",
        },
      },
      ...(fee > 0 ? { feeAccount: deps.config.swapFeeAccount } : {}),
    }),
  });
  return json(built);
}
