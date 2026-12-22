import { expect, test } from "bun:test";
import { loadPicture } from "./picture.ts";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const GOOD = "https://assets.geckoterminal.com/a.png";

test("a real picture from a known host comes through", async () => {
  const reply = await loadPicture(GOOD, async () => new Response(PNG));
  expect(reply.headers.get("content-type")).toBe("image/png");
  expect((await reply.arrayBuffer()).byteLength).toBe(PNG.byteLength);
});

test("it is not an open proxy", async () => {
  const never = () => Promise.reject(new Error("it asked"));
  for (const url of [
    null,
    "nonsense",
    "https://evil.example/a.png",
    "http://assets.geckoterminal.com/a.png",
    "https://assets.geckoterminal.com:8443/a.png",
    "https://assets.geckoterminal.com.evil.example/a.png",
    "https://user@evil.example/assets.geckoterminal.com",
  ]) {
    await expect(loadPicture(url, never)).rejects.toThrow("not from a site we read");
  }
  const redirect = async () =>
    new Response(null, { status: 302, headers: { location: "http://x" } });
  await expect(loadPicture(GOOD, redirect)).rejects.toThrow("did not load");
  await expect(loadPicture(GOOD, async () => new Response("<script>1</script>"))).rejects.toThrow(
    "not a picture",
  );
});
