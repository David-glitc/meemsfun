/** Turns a pasted link into a meem, and validates meems sent back by the browser. */
import type { Meem, MeemKind } from "../src/lib/launchpad/types.ts";
import { HttpError, httpsUrl, isRecord, optionalText } from "./http.ts";
import type { Fetch } from "./rpc.ts";
import { READER } from "./safe-fetch.ts";

const KINDS: readonly MeemKind[] = ["POST", "RATIO", "GIF", "IMAGE"];
export const MEDIA_PATH = /^\/api\/media\/([0-9a-f]{64})$/;

const isKind = (value: unknown): value is MeemKind => KINDS.some((k) => k === value);

/** Validates a meem. Media must be a file already uploaded here. */
export function readMeem(value: unknown, hasMedia: (hash: string) => boolean): Meem {
  if (!isRecord(value) || !isKind(value["kind"])) {
    throw new HttpError(400, "meem.kind must be POST, RATIO, GIF or IMAGE");
  }
  const mediaUrl = optionalText(value["mediaUrl"], "meem.mediaUrl", 200);
  const hash = mediaUrl === null ? null : MEDIA_PATH.exec(mediaUrl)?.[1];
  if (hash === undefined || (hash !== null && !hasMedia(hash))) {
    throw new HttpError(400, "Upload the image first, then use its /api/media link");
  }
  const sourceUrl = optionalText(value["sourceUrl"], "meem.sourceUrl", 500);
  const meem: Meem = {
    kind: value["kind"],
    mediaUrl,
    sourceUrl: sourceUrl === null ? null : httpsUrl(sourceUrl, "meem.sourceUrl"),
    authorName: optionalText(value["authorName"], "meem.authorName", 80),
    authorHandle: optionalText(value["authorHandle"], "meem.authorHandle", 30),
    text: optionalText(value["text"], "meem.text", 1_000),
  };
  if (!meem.mediaUrl && !meem.text) {
    throw new HttpError(400, "A meem needs an image or some text");
  }
  return meem;
}

/** The canonical link of an X post, or null when this is not one. */
export function xPostUrl(raw: string): string | null {
  const url = URL.canParse(raw) ? new URL(raw) : null;
  if (
    url?.protocol !== "https:" ||
    !/^(www\.|mobile\.)?(x|twitter)\.com$/.test(url.hostname) ||
    url.port !== ""
  ) {
    return null;
  }
  const [, handle, id] = /^\/(\w{1,15})\/status\/(\d{1,20})(?:\/|$)/.exec(url.pathname) ?? [];
  return handle && id ? `https://x.com/${handle}/status/${id}` : null;
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
};

const decode = (words: string): string =>
  words.replace(/&(#x?[0-9a-f]{1,6}|[a-z]{2,6});/gi, (whole, code: string) => {
    if (!code.startsWith("#")) {
      return ENTITIES[code.toLowerCase()] ?? whole;
    }
    const hex = code[1] === "x" || code[1] === "X";
    const point = hex ? Number.parseInt(code.slice(2), 16) : Number(code.slice(1));
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
  });

/** Plain text of the post's paragraph. Tags are dropped before entities are decoded, once. */
export function postText(html: string): string | null {
  const paragraph = /<p[^>]*>([\s\S]*?)<\/p>/i.exec(html)?.[1];
  if (!paragraph) {
    return null;
  }
  const plain = decode(paragraph.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, ""));
  return optionalText(plain.slice(0, 1_000), "text", 1_000);
}

export async function resolvePost(postUrl: string, fetcher: Fetch): Promise<Meem> {
  // publish.twitter.com answers with a redirect to this host.
  const query = new URLSearchParams({ url: postUrl, omit_script: "true", dnt: "true" });
  const reply = await fetcher(`https://publish.x.com/oembed?${query}`, {
    redirect: "manual",
    headers: { ...READER, accept: "application/json" },
    signal: AbortSignal.timeout(8_000),
  }).catch(() => null);
  if (reply?.status === 404 || reply?.status === 403) {
    throw new HttpError(404, "X does not show that post publicly");
  }
  const body: unknown = reply?.ok ? await reply.json().catch(() => null) : null;
  if (!isRecord(body) || typeof body["html"] !== "string") {
    throw new HttpError(502, "X did not answer. Try again, or upload a screenshot.");
  }
  const author = typeof body["author_url"] === "string" ? body["author_url"] : "";
  return {
    kind: "POST",
    mediaUrl: null,
    sourceUrl: postUrl,
    authorName: optionalText(body["author_name"], "author", 80),
    authorHandle: /^https:\/\/(?:x|twitter)\.com\/(\w{1,15})$/.exec(author)?.[1] ?? null,
    text: postText(body["html"]),
  };
}

/** What a link is about, before its picture has been fetched. */
/** Who wrote a post, as its site shows them. Only X says this today. */
export type Author = { readonly pictureUrl: string | null; readonly verified: boolean };

export type Found = {
  readonly meem: Meem;
  readonly pictureUrl: string | null;
  readonly author?: Author;
};

/** The author's picture and check mark from X's post feed. */
function postAuthor(body: unknown): Author | undefined {
  const user = isRecord(body) && isRecord(body["user"]) ? body["user"] : null;
  if (!user) {
    return undefined;
  }
  const picture = https(user["profile_image_url_https"]);
  return {
    pictureUrl:
      picture && new URL(picture).hostname === "pbs.twimg.com"
        ? picture.replace("_normal.", "_400x400.")
        : null,
    verified: user["is_blue_verified"] === true || user["verified"] === true,
  };
}

const https = (value: unknown): string | null =>
  typeof value === "string" && value.startsWith("https://") && URL.canParse(value) ? value : null;

/** The widget feed wants this in the address. It is arithmetic on the post's number, not a key. */
const widgetToken = (id: string): string =>
  ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "");

/** The full-size source of an X picture, when the link is one of X's own picture hosts. */
function originalTwimg(value: unknown): string | null {
  const url = twimg(value);
  if (!url) {
    return null;
  }
  const parsed = new URL(url);
  parsed.searchParams.set("name", "orig");
  return parsed.href;
}

/** A post's first picture, or the still of its first video, from the feed X's own embeds read. */
export function postPicture(body: unknown): string | null {
  const media = isRecord(body) && Array.isArray(body["mediaDetails"]) ? body["mediaDetails"] : [];
  const first: unknown = media[0];
  return isRecord(first) ? originalTwimg(first["media_url_https"]) : null;
}

/** Asks twice, because this feed is the only place a post's picture is. */
async function readWidget(url: string, fetcher: Fetch): Promise<unknown> {
  for (let go = 0; go < 2; go += 1) {
    const reply = await fetcher(url, {
      redirect: "manual",
      headers: READER,
      signal: AbortSignal.timeout(6_000),
    }).catch(() => null);
    const body: unknown = reply?.ok ? await reply.json().catch(() => null) : null;
    if (body !== null) {
      return body;
    }
  }
  return null;
}

/** The post from that same feed, for when X's other answer does not arrive. */
function widgetPost(body: unknown, postUrl: string): Meem | null {
  const user = isRecord(body) && isRecord(body["user"]) ? body["user"] : null;
  const words = isRecord(body) ? short(body["text"], 1_000) : null;
  return user && words
    ? {
        kind: "POST",
        mediaUrl: null,
        sourceUrl: postUrl,
        authorName: short(user["name"], 80),
        authorHandle: short(user["screen_name"], 15),
        text: decode(words),
      }
    : null;
}

/** The link at the end of a post stands for its photo, so it goes once we have the photo. */
export const withoutPhotoLink = (words: string | null): string | null =>
  words?.replace(/\s*(?:pic\.(?:twitter|x)\.com|https:\/\/t\.co)\/\w+\s*$/, "") || null;

/** fxtwitter, a public mirror of X. It still answers now that X's own widget feed says Forbidden. */
async function readMirror(id: string, fetcher: Fetch): Promise<unknown> {
  const reply = await fetcher(`https://api.fxtwitter.com/i/status/${id}`, {
    redirect: "manual",
    headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (compatible; bot)" },
    signal: AbortSignal.timeout(6_000),
  }).catch(() => null);
  const body: unknown = reply?.ok ? await reply.json().catch(() => null) : null;
  return isRecord(body) && isRecord(body["tweet"]) ? body["tweet"] : null;
}

const twimg = (value: unknown): string | null => {
  const url = https(value);
  return url && new URL(url).hostname === "pbs.twimg.com" ? url : null;
};

/** The post's first photo at full size, or the still of its first video or GIF, from the mirror. */
export function mirrorPicture(tweet: unknown): string | null {
  const media = isRecord(tweet) && isRecord(tweet["media"]) ? tweet["media"]["all"] : null;
  const first: unknown = Array.isArray(media) ? media[0] : null;
  if (!isRecord(first)) {
    return null;
  }
  return first["type"] === "photo" ? originalTwimg(first["url"]) : twimg(first["thumbnail_url"]);
}

/** The author's picture and check mark from the mirror. */
export function mirrorAuthor(tweet: unknown): Author | undefined {
  const user = isRecord(tweet) && isRecord(tweet["author"]) ? tweet["author"] : null;
  if (!user) {
    return undefined;
  }
  const picture = twimg(user["avatar_url"]);
  const check = isRecord(user["verification"]) ? user["verification"]["verified"] : false;
  return {
    pictureUrl: picture ? picture.replace(/_(normal|bigger|200x200)\./, "_400x400.") : null,
    verified: check === true,
  };
}

/** The post itself from the mirror, for when X's own answer does not arrive. */
function mirrorPost(tweet: unknown, postUrl: string): Meem | null {
  const user = isRecord(tweet) && isRecord(tweet["author"]) ? tweet["author"] : null;
  const words = isRecord(tweet) ? short(tweet["text"], 1_000) : null;
  return user
    ? {
        kind: "POST",
        mediaUrl: null,
        sourceUrl: postUrl,
        authorName: short(user["name"], 80),
        authorHandle: short(user["screen_name"], 15),
        text: words === null ? null : decode(words),
      }
    : null;
}

export async function findPost(postUrl: string, fetcher: Fetch): Promise<Found> {
  const id = postUrl.slice(postUrl.lastIndexOf("/") + 1);
  const query = new URLSearchParams({ id, token: widgetToken(id) });
  const [page, mirror] = await Promise.allSettled([
    resolvePost(postUrl, fetcher),
    readMirror(id, fetcher),
  ]);
  const tweet = mirror.status === "fulfilled" ? mirror.value : null;
  let pictureUrl = mirrorPicture(tweet);
  let author = mirrorAuthor(tweet);
  let meem = page.status === "fulfilled" ? page.value : mirrorPost(tweet, postUrl);
  // X's own widget feed, in case the mirror is down and X opens it again.
  if (!tweet) {
    const body = await readWidget(
      `https://cdn.syndication.twimg.com/tweet-result?${query}`,
      fetcher,
    );
    pictureUrl = postPicture(body);
    author = postAuthor(body);
    meem ??= widgetPost(body, postUrl);
  }
  if (!meem) {
    throw page.status === "rejected" ? page.reason : new HttpError(502, "X did not answer");
  }
  return author ? { meem, pictureUrl, author } : { meem, pictureUrl };
}

const OEMBED: readonly { readonly host: RegExp; readonly at: string }[] = [
  { host: /(^|\.)tiktok\.com$/, at: "https://www.tiktok.com/oembed" },
  { host: /(^|\.)(youtube\.com|youtu\.be)$/, at: "https://www.youtube.com/oembed" },
];

/** Sites that describe a post when asked. Null for the others, and when one does not answer. */
export async function findEmbed(raw: string, fetcher: Fetch): Promise<Found | null> {
  const { hostname, href } = new URL(raw);
  const site = OEMBED.find(({ host }) => host.test(hostname));
  if (!site) {
    return null;
  }
  const query = new URLSearchParams({ url: href, format: "json" });
  const reply = await fetcher(`${site.at}?${query}`, {
    redirect: "manual",
    headers: READER,
    signal: AbortSignal.timeout(8_000),
  }).catch(() => null);
  const body: unknown = reply?.ok ? await reply.json().catch(() => null) : null;
  // TikTok answers without either for some videos. Then the page itself gets a try.
  return isRecord(body) && (short(body["title"], 1) || https(body["thumbnail_url"]))
    ? {
        meem: linkMeem(href, body["title"], body["author_name"]),
        pictureUrl: https(body["thumbnail_url"]),
      }
    : null;
}

const short = (value: unknown, max: number): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, max) : null;

export const linkMeem = (url: string, title: unknown = null, author: unknown = null): Meem => ({
  kind: "IMAGE",
  mediaUrl: null,
  sourceUrl: url,
  authorName: short(author, 80),
  authorHandle: null,
  text: short(title, 300),
});

/** The picture and title a page offers to anybody who links to it. */
export function readPage(html: string, url: URL): Found {
  const tags = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\s[^>]{1,2000}>/gi)) {
    const name = /\b(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const value = content?.[1] ?? content?.[2];
    if (name && value && !tags.has(name)) {
      tags.set(name, decode(value));
    }
  }
  const title = tags.get("og:title");
  // Instagram wraps the caption as: Name on Instagram: "caption"
  const insta = /^(.{1,80}?) on Instagram: "([\s\S]*?)"?$/.exec(title ?? "");
  const picture =
    tags.get("og:image:secure_url") ?? tags.get("og:image") ?? tags.get("twitter:image");
  return {
    meem: insta ? linkMeem(url.href, insta[2], insta[1]) : linkMeem(url.href, title),
    pictureUrl: picture && URL.canParse(picture, url) ? https(new URL(picture, url).href) : null,
  };
}

/** A link a person typed, as a full https address, or null when it is not one. */
function typedLink(value: unknown, allowed: RegExp | null): URL | null {
  const raw = short(value, 200);
  if (!raw) {
    return null;
  }
  const withScheme = /^https?:\/\//i.test(raw)
    ? raw.replace(/^http:/i, "https:")
    : `https://${raw}`;
  const url = URL.canParse(withScheme) ? new URL(withScheme) : null;
  if (!url || url.username || url.password || !url.hostname.includes(".")) {
    return null;
  }
  return allowed && !allowed.test(url.hostname) ? null : url;
}

const X_HOST = /^(www\.|mobile\.)?(x|twitter)\.com$/;
const HANDLE = /^@?(\w{1,15})$/;

/**
 * The social links trading sites read from a coin's metadata (`website`, `twitter`, `telegram`,
 * as pump.fun writes them). The X link falls back to the post the meem came from.
 */
export function socialLinks(
  input: { website?: unknown; twitter?: unknown; telegram?: unknown },
  meem: Meem,
): { website?: string; twitter?: string; telegram?: string } {
  const handle = typeof input.twitter === "string" ? HANDLE.exec(input.twitter.trim()) : null;
  const twitter = handle
    ? `https://x.com/${handle[1]}`
    : (typedLink(input.twitter, X_HOST)?.href.replace("twitter.com", "x.com") ??
      (meem.sourceUrl && xPostUrl(meem.sourceUrl)));
  const group = typeof input.telegram === "string" ? HANDLE.exec(input.telegram.trim()) : null;
  const telegram = group
    ? `https://t.me/${group[1]}`
    : typedLink(input.telegram, /^(t\.me|telegram\.me)$/)?.href;
  const website = typedLink(input.website, null)?.href;
  return {
    ...(website ? { website } : {}),
    ...(twitter ? { twitter } : {}),
    ...(telegram ? { telegram } : {}),
  };
}
