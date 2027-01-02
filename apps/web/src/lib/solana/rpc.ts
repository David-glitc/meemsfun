/** Solana access through the same-origin Worker proxy, so the RPC key never reaches the browser. */
import "./buffer-bigint.ts";
import { Connection } from "@solana/web3.js";
import type { PublicConfig } from "../launchpad/types.ts";

const RETRY_STATUSES = new Set([429, 502, 503, 504]);
const MAX_ATTEMPTS = 5;

export const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

/** The RPC answered and said no, so a transaction sent this way did not reach the network. */
export class RpcRefusedError extends Error {}

/**
 * Bounded retries for a busy RPC. Sending the same signed transaction twice is safe: the network
 * accepts each signature once.
 */
async function fetchWithRetry(...[input, init]: Parameters<typeof fetch>): Promise<Response> {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(input, init).catch((error: unknown) => {
      if (attempt >= MAX_ATTEMPTS) {
        throw error;
      }
      return null;
    });
    if (response?.ok) {
      return response;
    }
    if (response && !RETRY_STATUSES.has(response.status)) {
      throw new RpcRefusedError("Solana refused the request. Try again later.");
    }
    if (attempt >= MAX_ATTEMPTS) {
      throw new Error("Solana is busy. Try again in a minute.");
    }
    await wait(250 * 2 ** (attempt - 1) + Math.floor(Math.random() * 200));
  }
}

let shared: Connection | null = null;

export function getConnection(): Connection {
  shared ??= new Connection(new URL("/api/rpc", window.location.origin).toString(), {
    commitment: "confirmed",
    disableRetryOnRateLimit: true,
    fetch: Object.assign(fetchWithRetry, { preconnect: () => undefined }),
  });
  return shared;
}

export async function fetchPublicConfig(): Promise<PublicConfig> {
  const response = await fetch("/api/config").catch(() => null);
  if (!response?.ok) {
    throw new Error("MEEMS settings did not load. Try again.");
  }
  // Our own Worker builds this reply from the same type.
  const config: PublicConfig = await response.json();
  return config;
}

/** POST to our API. Throws the server's own message when it sends one. */
export async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const reply: T & { readonly error?: unknown } = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof reply.error === "string" ? reply.error : `The request failed (${response.status}).`,
    );
  }
  return reply;
}
