/** Server-side fetches of links people paste: public https hosts only, every redirect re-checked. */
import { HttpError, httpsUrl, readBytes } from "./http.ts";
import type { Fetch } from "./rpc.ts";

const PRIVATE_SUFFIX =
  /(^|\.)(localhost|local|internal|intranet|lan|home|corp|private|test|example|invalid|onion|arpa)$/;

/** Blocks IP literals of every form, single-label names and reserved suffixes. */
export function assertPublicUrl(raw: string, ownHost: string): URL {
  const url = new URL(httpsUrl(raw, "The link"));
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const blocked =
    host.startsWith("[") ||
    /^[\d.]+$/.test(host) ||
    !host.includes(".") ||
    PRIVATE_SUFFIX.test(host) ||
    host === ownHost ||
    // Public names that resolve to whatever address is written in them.
    /(^|\.)(nip\.io|sslip\.io|xip\.io|localtest\.me|lvh\.me)$/.test(host) ||
    (url.port !== "" && url.port !== "443");
  if (blocked) {
    throw new HttpError(400, "That link points somewhere we do not fetch from");
  }
  return url;
}

export const MAX_MEDIA_BYTES = 6_000_000;

/** The image type from magic bytes. SVG and everything else is refused. */
export function imageType(bytes: Uint8Array): string | null {
  const ascii = (from: number, to: number): string => String.fromCharCode(...bytes.slice(from, to));
  if (ascii(0, 8) === "\u0089PNG\r\n\u001a\n") {
    return "image/png";
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") {
    return "image/gif";
  }
  return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP" ? "image/webp" : null;
}

export type Image = { readonly bytes: Uint8Array<ArrayBuffer>; readonly type: string };

/** Workers send no name of their own, and X and others refuse a request without one. */
export const READER = { "user-agent": "Mozilla/5.0 (compatible; LinkPreview/1.0)" };

/** Follows redirects by hand, so every stop is checked. */
export async function fetchPublic(
  raw: string,
  ownHost: string,
  fetcher: Fetch,
  accept: string,
): Promise<{ readonly bytes: Uint8Array<ArrayBuffer>; readonly url: URL }> {
  let url = assertPublicUrl(raw, ownHost);
  for (let hop = 0; hop < 4; hop += 1) {
    const reply = await fetcher(url.href, {
      redirect: "manual",
      headers: { ...READER, accept },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (!reply) {
      throw new HttpError(502, "That link did not answer");
    }
    const location = reply.headers.get("location");
    if (reply.status >= 300 && reply.status < 400 && location) {
      await reply.body?.cancel();
      if (!URL.canParse(location, url)) {
        throw new HttpError(400, "That link redirects somewhere we cannot follow");
      }
      url = assertPublicUrl(new URL(location, url).href, ownHost);
      continue;
    }
    if (!reply.ok) {
      await reply.body?.cancel();
      throw new HttpError(502, `That link answered ${reply.status}`);
    }
    return { bytes: await readBytes(reply, MAX_MEDIA_BYTES), url };
  }
  throw new HttpError(400, "That link redirects too many times");
}

export async function fetchImage(raw: string, ownHost: string, fetcher: Fetch): Promise<Image> {
  const accept = "image/png,image/jpeg,image/gif,image/webp";
  const { bytes } = await fetchPublic(raw, ownHost, fetcher, accept);
  const type = imageType(bytes);
  if (!type) {
    throw new HttpError(415, "Use a direct link to a PNG, JPEG, GIF or WebP image");
  }
  return { bytes, type };
}
