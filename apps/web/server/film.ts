/** Films with byte ranges, so a browser can seek in them. */

/**
 * Static assets answer every request with the whole file, so a browser cannot seek in a film.
 * Films go through here: a byte range gets just those bytes, as 206 Partial Content.
 */
export async function serveFilm(
  request: Request,
  assets: { fetch(request: Request): Promise<Response> },
): Promise<Response> {
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
  const whole = await assets.fetch(new Request(request.url, { method: "GET" }));
  if (!whole.ok || !range) {
    const headers = new Headers(whole.headers);
    headers.set("accept-ranges", "bytes");
    return new Response(request.method === "HEAD" ? null : whole.body, {
      status: whole.status,
      headers,
    });
  }
  const bytes = await whole.arrayBuffer();
  const size = bytes.byteLength;
  const [, from = "", to = ""] = range;
  // "bytes=-500" means the last 500 bytes.
  const start = from === "" ? Math.max(0, size - Number(to)) : Number(from);
  const end = from === "" || to === "" ? size - 1 : Math.min(Number(to), size - 1);
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
  }
  const headers = new Headers(whole.headers);
  headers.set("accept-ranges", "bytes");
  headers.set("content-range", `bytes ${start}-${end}/${size}`);
  headers.set("content-length", String(end - start + 1));
  return new Response(request.method === "HEAD" ? null : bytes.slice(start, end + 1), {
    status: 206,
    headers,
  });
}
