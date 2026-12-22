/** Small HTTP and validation helpers shared by every route. */

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type Json = Readonly<Record<string, unknown>>;

export function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A trimmed string within limits, or a 400. Control characters are removed, newlines kept. */
export function text(value: unknown, name: string, max: number, min = 0): string {
  if (typeof value !== "string") {
    throw new HttpError(400, `${name} must be text`);
  }
  // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping them is the point
  const clean = value.replace(/[\u0000-\u0009\u000b-\u001f\u007f‪-‮⁦-⁩]/g, "");
  const trimmed = clean.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw new HttpError(400, `${name} must be ${min} to ${max} characters`);
  }
  return trimmed;
}

export function optionalText(value: unknown, name: string, max: number): string | null {
  return value === undefined || value === null || value === "" ? null : text(value, name, max);
}

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;
export const HASH = /^[0-9a-f]{64}$/;

export const isAddress = (value: unknown): value is string =>
  typeof value === "string" && ADDRESS.test(value);

export function address(value: unknown, name: string): string {
  if (!isAddress(value)) {
    throw new HttpError(400, `${name} is not a Solana address`);
  }
  return value;
}

export function txSignature(value: unknown, name = "signature"): string {
  if (typeof value !== "string" || !SIGNATURE.test(value)) {
    throw new HttpError(400, `${name} is not a Solana transaction signature`);
  }
  return value;
}

export function httpsUrl(value: string, name: string): string {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url?.protocol !== "https:" || url.username || url.password) {
    throw new HttpError(400, `${name} must be an https link`);
  }
  return url.href;
}

export function json(data: unknown, status = 200, cacheControl = "no-store"): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": cacheControl, "x-content-type-options": "nosniff" },
  });
}

export function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) {
    return json({ error: error.message }, error.status);
  }
  // Unknown failures keep their detail out of the reply.
  return json({ error: "Something broke on our side. Try again." }, 500);
}

/** Reads at most `limit` bytes, whatever content-length claims. */
export async function readBytes(
  source: Request | Response,
  limit: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(source.headers.get("content-length") ?? 0) > limit) {
    throw new HttpError(413, `Too large. The limit is ${Math.floor(limit / 1_024)} KB`);
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = source.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new HttpError(413, `Too large. The limit is ${Math.floor(limit / 1_024)} KB`);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export function parseJson(raw: string): unknown {
  try {
    const value: unknown = JSON.parse(raw);
    return value;
  } catch {
    throw new HttpError(400, "The request body is not valid JSON");
  }
}

export async function readJson(request: Request, limit = 16_384): Promise<Json> {
  const body = parseJson(new TextDecoder().decode(await readBytes(request, limit)));
  if (!isRecord(body)) {
    throw new HttpError(400, "The request body must be a JSON object");
  }
  return body;
}

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;

/** Writes and proxies only answer our own pages. Browsers always send Origin on POST. */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  const from = origin && URL.canParse(origin) ? new URL(origin) : null;
  const here = new URL(request.url);
  const local = from !== null && LOCAL.test(from.hostname) && LOCAL.test(here.hostname);
  if (from?.origin !== here.origin && !local) {
    throw new HttpError(403, "This endpoint only answers the MEEMS site");
  }
}

export async function sha256Hex(data: Uint8Array<ArrayBuffer> | string): Promise<string> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}
