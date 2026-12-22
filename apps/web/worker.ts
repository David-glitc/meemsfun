import { LaunchpadObject } from "./server/durable-object.ts";
import { type Env, publicConfig, readConfig } from "./server/env.ts";
import { serveFilm } from "./server/film.ts";
import {
  assertSameOrigin,
  errorResponse,
  HttpError,
  isAddress,
  isRecord,
  json,
  readJson,
} from "./server/http.ts";
import { isEvent } from "./server/ops.ts";
import { proxyRpc } from "./server/rpc.ts";
import { swapBuild, swapQuote } from "./server/swap.ts";

export { LaunchpadObject };

const fetcher = (url: string, init?: RequestInit): Promise<Response> => fetch(url, init);

function launchpadOf(env: Env): { fetch(request: Request): Promise<Response> } {
  return env.LAUNCHPAD.get(env.LAUNCHPAD.idFromName(`launchpad-${readConfig(env).cluster}`));
}

/** Same-origin, rate limit, and for swaps the death rule. Throws what the visitor should read. */
async function guard(
  request: Request,
  env: Env,
  bucket: "rpc" | "swap" | "event",
  extra: readonly (readonly [string, string])[] = [],
): Promise<void> {
  assertSameOrigin(request);
  const query = new URLSearchParams([
    ["bucket", bucket],
    ["ip", request.headers.get("cf-connecting-ip") ?? "local"],
    ...extra.map(([key, value]): [string, string] => [key, value]),
  ]);
  const reply = await launchpadOf(env).fetch(
    new Request(`${new URL(request.url).origin}/internal/limit?${query}`),
  );
  if (!reply.ok) {
    const body: unknown = await reply.json().catch(() => null);
    const reason = isRecord(body) && typeof body["error"] === "string" ? body["error"] : null;
    throw new HttpError(reply.status, reason ?? "That is not available right now.");
  }
}

async function swapMints(request: Request): Promise<readonly (readonly [string, string])[]> {
  const body = await readJson(request.clone(), 65_536);
  const quote = isRecord(body["quoteResponse"]) ? body["quoteResponse"] : body;
  return [quote["inputMint"], quote["outputMint"]]
    .filter(isAddress)
    .map((mint) => ["mint", mint] as const);
}

async function recordEvent(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request, 512);
  const { name } = body;
  if (!isEvent(name)) {
    throw new HttpError(400, "Unknown event");
  }
  await guard(request, env, "event", [["event", name]]);
  const page = typeof body["page"] === "string" ? body["page"].slice(0, 40) : "";
  const country = request.headers.get("cf-ipcountry") ?? "";
  env.ANALYTICS?.writeDataPoint({ indexes: [name], blobs: [name, page, country], doubles: [1] });
  return new Response(null, { status: 204 });
}

async function health(request: Request, env: Env): Promise<Response> {
  const reply = await launchpadOf(env).fetch(
    new Request(`${new URL(request.url).origin}/internal/health`),
  );
  const services: unknown = await reply.json();
  const list = Array.isArray(services) ? services.filter(isRecord) : [];
  return json({ ok: list.every((s) => s["ok"] === true), services: list });
}

async function route(request: Request, env: Env, url: URL): Promise<Response> {
  const config = readConfig(env);
  const swapDeps = { config, apiKey: env.JUPITER_API_KEY, fetcher };
  switch (`${request.method} ${url.pathname}`) {
    case "GET /api/health":
      return health(request, env);
    case "GET /api/config":
      return json(publicConfig(config));
    case "POST /api/events":
      return recordEvent(request, env);
    case "POST /api/rpc":
      await guard(request, env, "rpc");
      return proxyRpc(request, config.rpcUrls, fetcher);
    case "POST /api/swap/quote":
      await guard(request, env, "swap", await swapMints(request));
      return swapQuote(request, swapDeps);
    case "POST /api/swap/build":
      await guard(request, env, "swap", await swapMints(request));
      return swapBuild(request, swapDeps);
  }
  return launchpadOf(env).fetch(request);
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/assets/film/")) {
      return serveFilm(request, env.ASSETS);
    }
    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS.fetch(request);
    }
    try {
      return await route(request, env, url);
    } catch (error) {
      if (!(error instanceof HttpError)) {
        // biome-ignore lint/suspicious/noConsole: this is what Workers Logs records
        console.error("unhandled", url.pathname, error);
      }
      return errorResponse(error);
    }
  },
};

export default worker;
