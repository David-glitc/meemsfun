/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import {
  buildTrackedBadges,
  classifyOrigin,
  formatCreatorWalletBadge,
  formatKingBadge,
  formatMediaTypeBadge,
  formatOriginBadge,
  formatPostAgeBadge,
  formatRestreamCountBadge,
  formatRunTierBadge,
  formatSurvivorCountBadge,
  getOriginMeta,
  ORIGIN_META,
  type OriginId,
  originIcon,
  originLabel,
} from "./origin";

describe("classifyOrigin", () => {
  test("detects all supported social platforms across common URL shapes", () => {
    const cases: readonly [string, OriginId][] = [
      ["https://x.com/jack/status/20", "x"],
      ["https://twitter.com/jack/status/20?s=20", "x"],
      ["https://mobile.twitter.com/someone/status/12345", "x"],
      ["https://fxtwitter.com/user/status/99", "x"],
      ["https://vxtwitter.com/user/status/99", "x"],
      ["https://t.co/abc123", "x"],
      ["x.com/jack/status/20", "x"],
      ["https://www.tiktok.com/@creator/video/71234567890", "tiktok"],
      ["https://vm.tiktok.com/ZM8abc/", "tiktok"],
      ["https://vt.tiktok.com/ZS8xyz/", "tiktok"],
      ["https://www.instagram.com/p/C12345/", "instagram"],
      ["https://instagram.com/reel/C98765/", "instagram"],
      ["https://instagr.am/p/C12345/", "instagram"],
      ["https://www.reddit.com/r/solana/comments/abc123/meem/", "reddit"],
      ["https://old.reddit.com/r/memes/comments/xyz/", "reddit"],
      ["https://redd.it/abc123", "reddit"],
      ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtube"],
      ["https://youtube.com/shorts/abcdef123", "youtube"],
      ["https://youtu.be/dQw4w9WgXcQ", "youtube"],
      ["https://www.facebook.com/watch/?v=123456", "facebook"],
      ["https://fb.watch/abc123/", "facebook"],
      ["https://www.threads.net/@zuck/post/C123", "threads"],
      ["https://www.threads.com/@zuck/post/C123", "threads"],
      ["https://bsky.app/profile/alice.bsky.social/post/3k2", "bluesky"],
      ["https://warpcast.com/dwr.eth/0x1234", "farcaster"],
      ["https://farcaster.xyz/dwr.eth/0x1234", "farcaster"],
      ["https://t.me/channel/42", "telegram"],
      ["https://telegram.me/channel/42", "telegram"],
    ];

    for (const [url, expected] of cases) {
      const result = classifyOrigin(url);
      expect(result.id).toBe(expected);
      expect(result.url).not.toBeNull();
      expect(result.host).not.toBeNull();
    }
  });

  test("does not get fooled by lookalike or spoofed subdomains", () => {
    expect(classifyOrigin("https://x.com.evil.example/jack/status/20").id).toBe("other");
    expect(classifyOrigin("https://notreddit.com/r/solana").id).toBe("other");
    expect(classifyOrigin("https://faketiktok.org/video/1").id).toBe("other");
    expect(classifyOrigin("https://news.ycombinator.com/item?id=123").id).toBe("other");
  });

  test("returns upload for empty, null, plain text, or non-http schemes", () => {
    for (const value of [
      null,
      undefined,
      "",
      "   ",
      "just a meem caption with words",
      "javascript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "ftp://example.com/file.png",
    ]) {
      const result = classifyOrigin(value);
      expect(result.id).toBe("upload");
      expect(result.url).toBeNull();
      expect(result.host).toBeNull();
    }
  });

  test("exports labels and valid SVG icon descriptors for every origin", () => {
    const ids = Object.keys(ORIGIN_META) as OriginId[];
    expect(ids).toHaveLength(12);
    for (const id of ids) {
      const meta = getOriginMeta(id);
      expect(originLabel(id)).toBe(meta.label);
      expect(meta.label.length).toBeGreaterThan(0);
      const icon = originIcon(id);
      expect(icon.viewBox).toBe("0 0 16 16");
      expect(icon.paths.length).toBeGreaterThan(0);
    }
  });
});

describe("tracked badge helpers", () => {
  test("formats each tracked badge cleanly", () => {
    expect(formatOriginBadge("https://www.tiktok.com/@a/video/1")).toMatchObject({
      kind: "origin",
      value: "TikTok",
      originId: "tiktok",
    });
    expect(formatOriginBadge("upload")).toMatchObject({
      kind: "origin",
      value: "Direct Upload",
      originId: "upload",
    });
    expect(formatMediaTypeBadge("GIF")).toMatchObject({ kind: "mediaType", value: "GIF" });
    expect(formatMediaTypeBadge("video")).toMatchObject({ kind: "mediaType", value: "Video" });
    expect(formatMediaTypeBadge(null)).toBeNull();

    expect(formatPostAgeBadge(45)).toMatchObject({ kind: "postAge", value: "45s old" });
    expect(formatPostAgeBadge(600)).toMatchObject({ kind: "postAge", value: "10m old" });
    expect(formatPostAgeBadge(7_200)).toMatchObject({ kind: "postAge", value: "2h old" });
    expect(formatPostAgeBadge(172_800)).toMatchObject({ kind: "postAge", value: "2d old" });
    expect(formatPostAgeBadge(-5)).toBeNull();

    expect(formatCreatorWalletBadge("HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC")).toMatchObject({
      kind: "creatorWallet",
      value: "HLnp…TLcC",
    });
    expect(formatRunTierBadge("SPRINT")).toMatchObject({
      kind: "runTier",
      value: "1h Sprint",
      tone: "live",
    });
    expect(formatRestreamCountBadge(0)).toBeNull();
    expect(formatRestreamCountBadge(1)).toMatchObject({ value: "1 restream" });
    expect(formatRestreamCountBadge(3)).toMatchObject({ value: "3 restreams" });
    expect(formatKingBadge(false)).toBeNull();
    expect(formatKingBadge(true)).toMatchObject({ kind: "isKing", value: "King", tone: "gold" });
    expect(formatSurvivorCountBadge(1)).toMatchObject({ value: "1 survivor" });
    expect(formatSurvivorCountBadge(14)).toMatchObject({ value: "14 survivors" });
  });

  test("buildTrackedBadges assembles all present badges in order", () => {
    const badges = buildTrackedBadges({
      sourceUrl: "https://bsky.app/profile/alice.bsky.social/post/123",
      mediaType: "VIDEO",
      postCreatedAt: 1_000,
      nowSeconds: 4_600,
      creatorWallet: "HLnpSz9h2S4hiLQ43rnSD9XkcUThA7B8hQMKmDaiTLcC",
      runTier: "FLASH",
      restreamCount: 2,
      isKing: true,
      survivorCount: 5,
    });

    expect(badges.map((b) => b.kind)).toEqual([
      "origin",
      "mediaType",
      "postAge",
      "creatorWallet",
      "runTier",
      "restreamCount",
      "isKing",
      "survivorCount",
    ]);
    expect(badges[0]).toMatchObject({ value: "Bluesky", originId: "bluesky" });
    expect(badges[2]).toMatchObject({ value: "1h old" });
    expect(badges[4]).toMatchObject({ value: "15m Flash" });
    expect(badges[5]).toMatchObject({ value: "2 restreams" });
    expect(badges[6]).toMatchObject({ value: "King" });
    expect(badges[7]).toMatchObject({ value: "5 survivors" });
  });
});
