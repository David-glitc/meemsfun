import { describe, expect, test } from "bun:test";
import { serveFilm } from "./film.ts";

const BYTES = new Uint8Array(Array.from({ length: 100 }, (_, i) => i));
const assets = {
  fetch: async () => new Response(BYTES, { headers: { "content-type": "video/webm" } }),
};
const ask = (range?: string) =>
  serveFilm(
    new Request("https://meems.test/assets/film/story.webm", {
      headers: range ? { range } : {},
    }),
    assets,
  );

describe("films", () => {
  test("a byte range gets just those bytes as 206", async () => {
    const reply = await ask("bytes=10-19");
    expect(reply.status).toBe(206);
    expect(reply.headers.get("content-range")).toBe("bytes 10-19/100");
    expect([...new Uint8Array(await reply.arrayBuffer())]).toEqual([
      10, 11, 12, 13, 14, 15, 16, 17, 18, 19,
    ]);
  });

  test("open-ended and suffix ranges, a range past the end, and no range", async () => {
    expect((await ask("bytes=90-")).headers.get("content-range")).toBe("bytes 90-99/100");
    expect((await ask("bytes=-5")).headers.get("content-range")).toBe("bytes 95-99/100");
    expect((await ask("bytes=200-")).status).toBe(416);
    const whole = await ask();
    expect(whole.status).toBe(200);
    expect(whole.headers.get("accept-ranges")).toBe("bytes");
  });
});
