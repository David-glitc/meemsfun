/**
 * Token pictures for share cards. A browser may show a picture from another site but not draw it, so
 * the Worker fetches it. Only known picture hosts, and only real pictures, so it is not an open proxy.
 */
import { HttpError } from "./http.ts";
import { detectMediaMime } from "./media.ts";
import type { Fetch } from "./rpc.ts";

const HOSTS: readonly string[] = [
  "assets.geckoterminal.com",
  "coin-images.coingecko.com",
  "assets.coingecko.com",
  "cdn.dexscreener.com",
  "static.datapi.jup.ag",
];
const MOST_BYTES = 4_000_000;

export async function loadPicture(source: string | null, fetcher: Fetch): Promise<Response> {
  const url = source && URL.canParse(source) ? new URL(source) : null;
  if (url?.protocol !== "https:" || url.port !== "" || !HOSTS.includes(url.hostname)) {
    throw new HttpError(400, "That picture is not from a site we read");
  }
  // A redirect could lead anywhere, so it counts as a failure.
  const reply = await fetcher(url.href, {
    redirect: "manual",
    signal: AbortSignal.timeout(8_000),
  }).catch(() => null);
  if (!reply?.ok || Number(reply.headers.get("content-length") ?? 0) > MOST_BYTES) {
    await reply?.body?.cancel();
    throw new HttpError(502, "That picture did not load");
  }
  const bytes = new Uint8Array(await reply.arrayBuffer());
  const mime = detectMediaMime(bytes, reply.headers.get("content-type"));
  if (bytes.byteLength > MOST_BYTES || !mime?.startsWith("image/")) {
    throw new HttpError(502, "That is not a picture we can use");
  }
  return new Response(bytes, {
    headers: {
      "content-type": mime,
      "cache-control": "public, max-age=86400",
      "x-content-type-options": "nosniff",
    },
  });
}
