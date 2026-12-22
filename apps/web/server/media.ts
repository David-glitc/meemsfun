/**
 * Chunked media uploads (<= 10 MB) and HTTP Range serving backed by Durable Object SQLite.
 * Stores files in 1.5 MB chunks (safely under SQLite's ~2 MB row limit), validates magic bytes,
 * and strictly rejects SVG and HTML.
 */
import { type Db, num, str } from "./db.ts";
import { HttpError, sha256Hex } from "./http.ts";

export const MAX_UPLOAD_BYTES = 10_000_000;
export const MEDIA_CHUNK_BYTES = 1_500_000;
const MULTIPART_OVERHEAD_BYTES = 65_536;

export type AllowedMediaMime =
  | "image/jpeg"
  | "image/png"
  | "image/gif"
  | "image/webp"
  | "video/mp4"
  | "video/webm";

export type MediaMeta = {
  readonly id: string;
  readonly mime: AllowedMediaMime;
  readonly size: number;
  readonly chunkSize: number;
  readonly chunkCount: number;
  readonly at: number;
};

export type ParsedUpload = {
  readonly id: string;
  readonly mime: AllowedMediaMime;
  readonly size: number;
  readonly claimedMime: string | null;
  readonly chunks: readonly Uint8Array<ArrayBuffer>[];
};

export interface MediaStorage {
  has(id: string): boolean;
  meta(id: string): MediaMeta | null;
  put(meta: MediaMeta, chunks: readonly Uint8Array<ArrayBuffer>[]): void;
  readRange(id: string, start: number, end: number): Uint8Array<ArrayBuffer> | null;
  setHidden(id: string, hidden: boolean): boolean;
}

const MP4_BRANDS = new Set([
  "isom",
  "iso2",
  "iso3",
  "iso4",
  "iso5",
  "iso6",
  "mp41",
  "mp42",
  "M4V ",
  "M4A ",
  "avc1",
  "qt  ",
  "MSNV",
  "f4v ",
  "dash",
  "3gp4",
  "3gp5",
  "3gp6",
  "3g2a",
]);

function ascii(bytes: Uint8Array, from: number, to: number): string {
  return String.fromCharCode(...bytes.subarray(from, to));
}

function normalizeMime(mime: string | null | undefined): string {
  return (mime ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
}

/** Rejects SVG, HTML, and XML MIME types before sniffing bytes. */
export function isForbiddenMime(mime: string | null | undefined): boolean {
  const clean = normalizeMime(mime);
  if (!clean) {
    return false;
  }
  return (
    clean === "image/svg+xml" ||
    clean === "text/html" ||
    clean === "application/xhtml+xml" ||
    clean === "text/xml" ||
    clean === "application/xml" ||
    clean.includes("svg") ||
    clean.includes("html")
  );
}

/** Sniffs the leading bytes for SVG, HTML, or XML markup. */
export function looksLikeSvgOrHtml(bytes: Uint8Array): boolean {
  const limit = Math.min(bytes.byteLength, 512);
  let start = 0;
  // Skip UTF-8 BOM if present.
  if (limit >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    start = 3;
  }
  const head = new TextDecoder("utf-8", { fatal: false })
    .decode(bytes.subarray(start, limit))
    .trimStart()
    .toLowerCase();
  if (head.length === 0) {
    return false;
  }
  return (
    head.startsWith("<svg") ||
    head.startsWith("<!doctype html") ||
    head.startsWith("<html") ||
    head.startsWith("<script") ||
    head.startsWith("<head") ||
    head.startsWith("<body") ||
    head.startsWith("<iframe") ||
    head.startsWith("<?xml") ||
    head.includes("<svg") ||
    head.includes("<html") ||
    head.includes("<!doctype html") ||
    head.includes("<script")
  );
}

/** Validates media magic bytes for JPEG, PNG, GIF, WebP, MP4, and WebM. Rejects SVG/HTML. */
export function detectMediaMime(
  bytes: Uint8Array,
  claimedMime?: string | null,
): AllowedMediaMime | null {
  if (isForbiddenMime(claimedMime) || bytes.byteLength === 0) {
    return null;
  }
  if (looksLikeSvgOrHtml(bytes)) {
    return null;
  }
  if (bytes.byteLength >= 8 && ascii(bytes, 0, 8) === "\u0089PNG\r\n\u001a\n") {
    return "image/png";
  }
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.byteLength >= 6 &&
    (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a")
  ) {
    return "image/gif";
  }
  if (bytes.byteLength >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") {
    return "image/webp";
  }
  if (
    bytes.byteLength >= 12 &&
    ascii(bytes, 4, 8) === "ftyp" &&
    MP4_BRANDS.has(ascii(bytes, 8, 12))
  ) {
    return "video/mp4";
  }
  if (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return "video/webm";
  }
  return null;
}

export function splitIntoChunks(
  bytes: Uint8Array,
  chunkSize = MEDIA_CHUNK_BYTES,
): Uint8Array<ArrayBuffer>[] {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    const end = Math.min(offset + chunkSize, bytes.byteLength);
    const slice = new Uint8Array(end - offset);
    slice.set(bytes.subarray(offset, end));
    chunks.push(slice);
  }
  return chunks;
}

function concatChunks(chunks: readonly Uint8Array[], totalSize: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(totalSize);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function findSequence(haystack: Uint8Array, needle: Uint8Array, fromIndex = 0): number {
  if (needle.byteLength === 0 || haystack.byteLength < needle.byteLength) {
    return -1;
  }
  const last = haystack.byteLength - needle.byteLength;
  for (let i = fromIndex; i <= last; i += 1) {
    let matched = true;
    for (let j = 0; j < needle.byteLength; j += 1) {
      if (haystack[i + j] !== needle[j]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      return i;
    }
  }
  return -1;
}

function parseMultipartBoundary(contentType: string): string | null {
  const match = /boundary=(?:"([^"]+)"|([^\s;]+))/i.exec(contentType);
  const boundary = match?.[1] ?? match?.[2] ?? null;
  return boundary && boundary.length > 0 && boundary.length <= 128 ? boundary : null;
}

function extractMultipartFile(
  body: Uint8Array,
  boundary: string,
): { readonly bytes: Uint8Array<ArrayBuffer>; readonly mime: string | null } {
  const encoder = new TextEncoder();
  const delimiter = encoder.encode(`--${boundary}`);
  const headerSep = encoder.encode("\r\n\r\n");
  const decoder = new TextDecoder("utf-8", { fatal: false });

  let pos = findSequence(body, delimiter, 0);
  while (pos !== -1) {
    pos += delimiter.byteLength;
    // Closing boundary `--boundary--`
    if (body[pos] === 0x2d && body[pos + 1] === 0x2d) {
      break;
    }
    if (body[pos] === 0x0d && body[pos + 1] === 0x0a) {
      pos += 2;
    }
    const headerEnd = findSequence(body, headerSep, pos);
    if (headerEnd === -1) {
      break;
    }
    const headerText = decoder.decode(body.subarray(pos, headerEnd));
    const dataStart = headerEnd + headerSep.byteLength;
    const nextBoundary = findSequence(body, delimiter, dataStart);
    if (nextBoundary === -1) {
      break;
    }
    // Strip the trailing CRLF before the next boundary.
    let dataEnd = nextBoundary;
    if (dataEnd >= dataStart + 2 && body[dataEnd - 2] === 0x0d && body[dataEnd - 1] === 0x0a) {
      dataEnd -= 2;
    }

    const lines = headerText.split("\r\n");
    let disposition = "";
    let partMime: string | null = null;
    for (const line of lines) {
      const colon = line.indexOf(":");
      if (colon === -1) {
        continue;
      }
      const key = line.slice(0, colon).trim().toLowerCase();
      const val = line.slice(colon + 1).trim();
      if (key === "content-disposition") {
        disposition = val;
      } else if (key === "content-type") {
        partMime = val;
      }
    }
    const isFilePart = /filename=/i.test(disposition) || /name="(?:file|media)"/i.test(disposition);
    if (isFilePart) {
      const partBytes = new Uint8Array(dataEnd - dataStart);
      partBytes.set(body.subarray(dataStart, dataEnd));
      return { bytes: partBytes, mime: partMime };
    }
    pos = nextBoundary;
  }
  throw new HttpError(400, "No file part found in multipart upload");
}

async function streamBoundedBody(
  request: Request,
  maxBytes: number,
  sniffRawMime?: string | null,
): Promise<Uint8Array<ArrayBuffer>> {
  const claimedLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(claimedLength) && claimedLength > maxBytes) {
    throw new HttpError(413, "File is over the 10 MB limit");
  }
  const reader = request.body?.getReader();
  if (!reader) {
    throw new HttpError(400, "Upload body is empty");
  }

  const pieces: Uint8Array[] = [];
  let total = 0;
  let sniffed = sniffRawMime === undefined;
  const head = new Uint8Array(512);
  let headLen = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new HttpError(413, "File is over the 10 MB limit");
    }
    pieces.push(value);

    if (!sniffed) {
      const take = Math.min(value.byteLength, head.byteLength - headLen);
      if (take > 0) {
        head.set(value.subarray(0, take), headLen);
        headLen += take;
      }
      // Once we have enough bytes for magic-byte + SVG/HTML sniff, fail fast.
      if (headLen >= 64) {
        if (!detectMediaMime(head.subarray(0, headLen), sniffRawMime)) {
          await reader.cancel();
          throw new HttpError(415, "Upload a JPEG, PNG, GIF, WebP, MP4 or WebM file");
        }
        sniffed = true;
      }
    }
  }

  if (total === 0) {
    throw new HttpError(400, "Upload body is empty");
  }
  return concatChunks(pieces, total);
}

/**
 * Reads a raw binary or multipart/form-data upload while strictly enforcing <= 10 MB during
 * streaming, validates magic bytes, rejects SVG/HTML, and splits into 1.5 MB chunks.
 */
export async function readMediaUpload(request: Request): Promise<ParsedUpload> {
  const contentType = request.headers.get("content-type") ?? "";
  const isMultipart = normalizeMime(contentType) === "multipart/form-data";

  let fileBytes: Uint8Array<ArrayBuffer>;
  let claimedMime: string | null;

  if (isMultipart) {
    const boundary = parseMultipartBoundary(contentType);
    if (!boundary) {
      throw new HttpError(400, "Multipart upload is missing a boundary");
    }
    const rawBody = await streamBoundedBody(request, MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES);
    const extracted = extractMultipartFile(rawBody, boundary);
    if (extracted.bytes.byteLength === 0) {
      throw new HttpError(400, "Upload file is empty");
    }
    if (extracted.bytes.byteLength > MAX_UPLOAD_BYTES) {
      throw new HttpError(413, "File is over the 10 MB limit");
    }
    fileBytes = extracted.bytes;
    claimedMime = extracted.mime;
  } else {
    claimedMime = contentType || null;
    if (isForbiddenMime(claimedMime)) {
      throw new HttpError(415, "SVG and HTML uploads are not allowed");
    }
    fileBytes = await streamBoundedBody(request, MAX_UPLOAD_BYTES, claimedMime);
  }

  const mime = detectMediaMime(fileBytes, claimedMime);
  if (!mime) {
    throw new HttpError(415, "Upload a JPEG, PNG, GIF, WebP, MP4 or WebM file");
  }

  const id = await sha256Hex(fileBytes);
  const chunks = splitIntoChunks(fileBytes, MEDIA_CHUNK_BYTES);
  return { id, mime, size: fileBytes.byteLength, claimedMime, chunks };
}

/* ---------- Storage backends ---------- */

function toArrayBuffer(bytes: Uint8Array<ArrayBuffer>): ArrayBuffer {
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
    return bytes.buffer;
  }
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

function asUint8(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) {
    return value;
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  return null;
}

const ALLOWED_MIMES: ReadonlySet<string> = new Set<AllowedMediaMime>([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "video/mp4",
  "video/webm",
]);

function asAllowedMime(value: string): AllowedMediaMime | null {
  return ALLOWED_MIMES.has(value) ? (value as AllowedMediaMime) : null;
}

/** SQLite Durable Object chunked media store (`media_meta` + `media_chunks`). */
export class SqlMediaStore implements MediaStorage {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  has(id: string): boolean {
    const row = this.db.all("SELECT id FROM media_meta WHERE id = ? AND hidden = 0", id)[0];
    return row !== undefined;
  }

  meta(id: string): MediaMeta | null {
    const row = this.db.all(
      "SELECT id, mime, size, chunk_size, chunk_count, at FROM media_meta WHERE id = ? AND hidden = 0",
      id,
    )[0];
    if (!row) {
      return null;
    }
    const mime = asAllowedMime(str(row, "mime"));
    if (!mime) {
      return null;
    }
    return {
      id: str(row, "id"),
      mime,
      size: num(row, "size"),
      chunkSize: num(row, "chunk_size"),
      chunkCount: num(row, "chunk_count"),
      at: num(row, "at"),
    };
  }

  put(meta: MediaMeta, chunks: readonly Uint8Array<ArrayBuffer>[]): void {
    this.db.transaction(() => {
      const existing = this.db.all("SELECT id FROM media_meta WHERE id = ?", meta.id)[0];
      if (existing) {
        return;
      }
      this.db.all(
        `INSERT INTO media_meta (id, mime, size, chunk_size, chunk_count, at, hidden)
          VALUES (?, ?, ?, ?, ?, ?, 0)`,
        meta.id,
        meta.mime,
        meta.size,
        meta.chunkSize,
        meta.chunkCount,
        meta.at,
      );
      for (const [idx, chunk] of chunks.entries()) {
        this.db.all(
          "INSERT INTO media_chunks (id, idx, bytes) VALUES (?, ?, ?)",
          meta.id,
          idx,
          toArrayBuffer(chunk),
        );
      }
    });
  }

  readRange(id: string, start: number, end: number): Uint8Array<ArrayBuffer> | null {
    const info = this.meta(id);
    if (!info || start < 0 || end < start || end >= info.size) {
      return null;
    }
    const firstChunk = Math.floor(start / info.chunkSize);
    const lastChunk = Math.floor(end / info.chunkSize);
    const rows = this.db.all(
      "SELECT idx, bytes FROM media_chunks WHERE id = ? AND idx >= ? AND idx <= ? ORDER BY idx ASC",
      id,
      firstChunk,
      lastChunk,
    );
    const expectedCount = lastChunk - firstChunk + 1;
    if (rows.length !== expectedCount) {
      return null;
    }

    const out = new Uint8Array(end - start + 1);
    let written = 0;
    for (const row of rows) {
      const idx = num(row, "idx");
      const chunkBytes = asUint8(row["bytes"]);
      if (!chunkBytes) {
        return null;
      }
      const chunkGlobalStart = idx * info.chunkSize;
      const sliceStart = Math.max(0, start - chunkGlobalStart);
      const sliceEnd = Math.min(chunkBytes.byteLength, end - chunkGlobalStart + 1);
      const part = chunkBytes.subarray(sliceStart, sliceEnd);
      out.set(part, written);
      written += part.byteLength;
    }
    return written === out.byteLength ? out : null;
  }

  setHidden(id: string, hidden: boolean): boolean {
    const row = this.db.all(
      "UPDATE media_meta SET hidden = ? WHERE id = ? RETURNING hidden",
      hidden ? 1 : 0,
      id,
    )[0];
    return row !== undefined;
  }
}

/** In-memory chunked media store with identical chunking semantics (used when no Db is injected). */
export class MemoryMediaStore implements MediaStorage {
  private readonly items = new Map<
    string,
    { meta: MediaMeta; hidden: boolean; chunks: readonly Uint8Array<ArrayBuffer>[] }
  >();

  has(id: string): boolean {
    const entry = this.items.get(id);
    return entry !== undefined && !entry.hidden;
  }

  meta(id: string): MediaMeta | null {
    const entry = this.items.get(id);
    return entry && !entry.hidden ? entry.meta : null;
  }

  put(meta: MediaMeta, chunks: readonly Uint8Array<ArrayBuffer>[]): void {
    if (this.items.has(meta.id)) {
      return;
    }
    this.items.set(meta.id, { meta, hidden: false, chunks });
  }

  readRange(id: string, start: number, end: number): Uint8Array<ArrayBuffer> | null {
    const entry = this.items.get(id);
    if (!entry || entry.hidden || start < 0 || end < start || end >= entry.meta.size) {
      return null;
    }
    const { chunkSize } = entry.meta;
    const firstChunk = Math.floor(start / chunkSize);
    const lastChunk = Math.floor(end / chunkSize);
    const out = new Uint8Array(end - start + 1);
    let written = 0;
    for (let idx = firstChunk; idx <= lastChunk; idx += 1) {
      const chunkBytes = entry.chunks[idx];
      if (!chunkBytes) {
        return null;
      }
      const chunkGlobalStart = idx * chunkSize;
      const sliceStart = Math.max(0, start - chunkGlobalStart);
      const sliceEnd = Math.min(chunkBytes.byteLength, end - chunkGlobalStart + 1);
      const part = chunkBytes.subarray(sliceStart, sliceEnd);
      out.set(part, written);
      written += part.byteLength;
    }
    return written === out.byteLength ? out : null;
  }

  setHidden(id: string, hidden: boolean): boolean {
    const entry = this.items.get(id);
    if (!entry) {
      return false;
    }
    entry.hidden = hidden;
    return true;
  }
}

/* ---------- HTTP Range serving ---------- */

export type ByteRange = { readonly start: number; readonly end: number };

export function parseByteRange(header: string, size: number): ByteRange | null {
  if (size <= 0) {
    return null;
  }
  const trimmed = header.trim();
  if (!trimmed.toLowerCase().startsWith("bytes=")) {
    return null;
  }
  const spec = trimmed.slice(6).trim();
  // Multiple ranges are not supported; return null -> 416.
  if (spec.includes(",") || !spec.includes("-")) {
    return null;
  }
  const [rawStart = "", rawEnd = ""] = spec.split("-", 2);
  if (rawStart === "" && rawEnd === "") {
    return null;
  }
  if (rawStart === "") {
    // Suffix range: bytes=-500
    if (!/^\d+$/.test(rawEnd)) {
      return null;
    }
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) {
      return null;
    }
    const start = Math.max(0, size - suffix);
    return { start, end: size - 1 };
  }
  if (!/^\d+$/.test(rawStart)) {
    return null;
  }
  const start = Number(rawStart);
  if (!Number.isSafeInteger(start) || start < 0 || start >= size) {
    return null;
  }
  if (rawEnd === "") {
    return { start, end: size - 1 };
  }
  if (!/^\d+$/.test(rawEnd)) {
    return null;
  }
  const end = Math.min(Number(rawEnd), size - 1);
  if (!Number.isSafeInteger(end) || end < start) {
    return null;
  }
  return { start, end };
}

function baseMediaHeaders(mime: string, contentLength: number): Record<string, string> {
  return {
    "content-type": mime,
    "content-length": String(contentLength),
    "accept-ranges": "bytes",
    // A day, not forever, so a takedown reaches caches.
    "cache-control": "public, max-age=86400",
    "access-control-allow-origin": "*",
    "content-security-policy": "default-src 'none'; sandbox",
    "x-content-type-options": "nosniff",
  };
}

export function serveMediaResponse(
  storage: MediaStorage,
  id: string,
  rangeHeader: string | null,
): Response | null {
  const info = storage.meta(id);
  if (!info) {
    return null;
  }
  if (rangeHeader !== null) {
    const range = parseByteRange(rangeHeader, info.size);
    if (!range) {
      return new Response(null, {
        status: 416,
        headers: {
          "content-range": `bytes */${info.size}`,
          "accept-ranges": "bytes",
          "x-content-type-options": "nosniff",
        },
      });
    }
    const slice = storage.readRange(id, range.start, range.end);
    if (!slice) {
      return null;
    }
    return new Response(slice, {
      status: 206,
      headers: {
        ...baseMediaHeaders(info.mime, slice.byteLength),
        "content-range": `bytes ${range.start}-${range.end}/${info.size}`,
      },
    });
  }
  const all = storage.readRange(id, 0, info.size - 1);
  if (!all) {
    return null;
  }
  return new Response(all, {
    status: 200,
    headers: baseMediaHeaders(info.mime, all.byteLength),
  });
}

/** Serves a legacy single-buffer media blob with identical Range + nosniff headers. */
export function serveBytesResponse(
  bytes: Uint8Array<ArrayBuffer>,
  mime: string,
  rangeHeader: string | null,
): Response {
  const size = bytes.byteLength;
  if (rangeHeader !== null) {
    const range = parseByteRange(rangeHeader, size);
    if (!range) {
      return new Response(null, {
        status: 416,
        headers: {
          "content-range": `bytes */${size}`,
          "accept-ranges": "bytes",
          "x-content-type-options": "nosniff",
        },
      });
    }
    const slice = bytes.slice(range.start, range.end + 1);
    return new Response(slice, {
      status: 206,
      headers: {
        ...baseMediaHeaders(mime, slice.byteLength),
        "content-range": `bytes ${range.start}-${range.end}/${size}`,
      },
    });
  }
  return new Response(bytes, {
    status: 200,
    headers: baseMediaHeaders(mime, size),
  });
}
