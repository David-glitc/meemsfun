import { describe, expect, test } from "bun:test";
import { mirrorAuthor, mirrorPicture, postPicture, readPage, socialLinks } from "./meem.ts";
import { harness } from "./testing.ts";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const site = (pages: Readonly<Record<string, () => Response>>) => async (url: string) => {
  const key = Object.keys(pages).find((start) => url.startsWith(start));
  return key
    ? (pages[key]?.() ?? new Response(null, { status: 404 }))
    : new Response(null, { status: 404 });
};
const OEMBED = () =>
  Response.json({
    html: "<p>gm pic.twitter.com/abc</p>",
    author_name: "Jack",
    author_url: "https://x.com/jack",
  });
const read = async (pages: Readonly<Record<string, () => Response>>, url: string) =>
  (await harness({}, site(pages)).post("/api/meem/resolve", { url })).body["meem"];

describe("a pasted post brings its own picture", () => {
  test("X: words, author and the first picture", async () => {
    const meem = await read(
      {
        "https://publish.x.com/": OEMBED,
        "https://cdn.syndication.twimg.com/": () =>
          Response.json({
            mediaDetails: [{ media_url_https: "https://pbs.twimg.com/media/a.jpg" }],
          }),
        "https://pbs.twimg.com/media/a.jpg?name=orig": () => new Response(PNG),
      },
      "https://x.com/jack/status/20",
    );
    expect(meem).toMatchObject({ kind: "IMAGE", text: "gm", authorHandle: "jack" });
    expect(String((meem as { mediaUrl: string }).mediaUrl)).toMatch(/^\/api\/media\/[0-9a-f]{64}$/);
  });

  test("X without a picture, or with that feed down, still has its words", async () => {
    const meem = await read({ "https://publish.x.com/": OEMBED }, "https://x.com/jack/status/20");
    expect(meem).toMatchObject({ kind: "POST", text: "gm pic.twitter.com/abc", mediaUrl: null });
  });

  test("X: either of its two feeds is enough", async () => {
    const meem = await read(
      {
        "https://cdn.syndication.twimg.com/": () =>
          Response.json({ text: "a &amp; b", user: { name: "Jack", screen_name: "jack" } }),
      },
      "https://x.com/jack/status/20",
    );
    expect(meem).toMatchObject({ kind: "POST", text: "a & b", authorHandle: "jack" });
  });

  test("TikTok: the title and the still", async () => {
    const meem = await read(
      {
        "https://www.tiktok.com/oembed": () =>
          Response.json({
            title: "cat",
            author_name: "Sam",
            thumbnail_url: "https://p16.tiktokcdn.com/t",
          }),
        "https://p16.tiktokcdn.com/t": () => new Response(PNG),
      },
      "https://www.tiktok.com/@sam/video/1",
    );
    expect(meem).toMatchObject({ text: "cat", authorName: "Sam", kind: "IMAGE" });
    expect((meem as { mediaUrl: string | null }).mediaUrl).not.toBeNull();
  });

  test("a site that refuses gives back an empty meem, so the page can ask for a screenshot", async () => {
    const url = "https://www.instagram.com/p/abc/";
    expect(await read({}, url)).toMatchObject({ mediaUrl: null, text: null, sourceUrl: url });
  });

  test("a page cannot point us at a private address", async () => {
    const meem = await read(
      {
        "https://blog.com/": () =>
          new Response('<meta property="og:image" content="https://169.254.169.254/x.png">'),
        "https://169.254.169.254/": () => new Response(PNG),
      },
      "https://blog.com/post",
    );
    expect(meem).toMatchObject({ mediaUrl: null });
  });
});

test("page tags are read in either order, with entities and relative links", () => {
  const { meem, pictureUrl } = readPage(
    `<meta content="Tom &amp; Jerry" property="og:title"><meta name='og:image' content='/a.png?x=1&amp;y=2'>`,
    new URL("https://blog.com/p/1"),
  );
  expect(meem.text).toBe("Tom & Jerry");
  expect(pictureUrl).toBe("https://blog.com/a.png?x=1&y=2");
});

test("an Instagram caption loses its wrapping", () => {
  const { meem } = readPage(
    '<meta property="og:title" content="Sam on Instagram: &quot;hi &#064;bob&quot;">',
    new URL("https://www.instagram.com/p/1/"),
  );
  expect(meem).toMatchObject({ authorName: "Sam", text: "hi @bob" });
});

test("only X's own picture host counts", () => {
  expect(postPicture({ mediaDetails: [{ media_url_https: "https://evil.com/a.jpg" }] })).toBeNull();
  expect(postPicture(null)).toBeNull();
});

const postMeem = {
  kind: "POST",
  mediaUrl: null,
  sourceUrl: "https://x.com/someone/status/123",
  authorName: null,
  authorHandle: null,
  text: "hi",
} as const;

test("social links become the full addresses trading sites read", () => {
  expect(
    socialLinks({ website: "meems.fun", twitter: "@meemsfun", telegram: "t.me/meems" }, postMeem),
  ).toEqual({
    website: "https://meems.fun/",
    twitter: "https://x.com/meemsfun",
    telegram: "https://t.me/meems",
  });
  expect(socialLinks({ twitter: "https://twitter.com/abc" }, postMeem).twitter).toBe(
    "https://x.com/abc",
  );
});

test("the X link falls back to the meem's post, and bad links are dropped", () => {
  expect(socialLinks({}, postMeem)).toEqual({ twitter: "https://x.com/someone/status/123" });
  expect(
    socialLinks(
      { website: "not a link", twitter: "https://evil.com/x", telegram: "https://evil.com" },
      { ...postMeem, sourceUrl: null },
    ),
  ).toEqual({});
});

test("the X mirror gives the post's picture and the author's", () => {
  const tweet = {
    author: {
      avatar_url: "https://pbs.twimg.com/profile_images/1/a_200x200.jpg",
      verification: { verified: true },
    },
    media: {
      all: [{ type: "video", thumbnail_url: "https://pbs.twimg.com/ext_tw_video_thumb/1/x.jpg" }],
    },
  };
  expect(mirrorPicture(tweet)).toBe("https://pbs.twimg.com/ext_tw_video_thumb/1/x.jpg");
  expect(
    mirrorPicture({
      media: {
        all: [
          {
            type: "photo",
            url: "https://pbs.twimg.com/media/abc?format=jpg&name=large",
          },
        ],
      },
    }),
  ).toBe("https://pbs.twimg.com/media/abc?format=jpg&name=orig");
  expect(mirrorAuthor(tweet)).toEqual({
    pictureUrl: "https://pbs.twimg.com/profile_images/1/a_400x400.jpg",
    verified: true,
  });
  expect(
    mirrorPicture({ media: { all: [{ type: "photo", url: "https://evil.com/a.jpg" }] } }),
  ).toBeNull();
  expect(mirrorPicture(null)).toBeNull();
});
