import type { RunTier } from "@meems/protocol/launchpad";
import type { PostAuthor } from "@/lib/api";
import type { Meem } from "@/lib/launchpad/types";

export type Mode = "MEEM" | "STARTUP";

/** What the first two screens hand to the last one. */
export type Draft = {
  readonly mode: Mode;
  readonly meem: Meem;
  readonly file: File | null;
  readonly name: string;
  readonly symbol: string;
  /** A post that was only words, kept so its card can be drawn again in another style. */
  readonly card?: { readonly meem: Meem; readonly author: PostAuthor | null };
  /** Set when an agent filled this in over MCP. */
  readonly agent?: {
    readonly id: string;
    readonly name: string;
    readonly runTier: RunTier;
    /** Made with this wallet's agent key. Another wallet can launch it, without the agent's name. */
    readonly for: string | null;
  };
};

export type Extras = {
  readonly website: string;
  readonly twitter: string;
  readonly telegram: string;
};

/** Where each kind starts. Both can be changed before launching. */
export const STARTS: Readonly<
  Record<Mode, { readonly runTier: RunTier; readonly creatorShareBps: number }>
> = {
  MEEM: { runTier: "SPRINT", creatorShareBps: 2_000 },
  STARTUP: { runTier: "MONTHLY", creatorShareBps: 3_200 },
};

export const BLANK_MEEM: Meem = {
  kind: "POST",
  mediaUrl: null,
  sourceUrl: null,
  authorName: null,
  authorHandle: null,
  text: null,
};

const MAX_BYTES = 10 * 1024 * 1024;
export const ACCEPTED_MEDIA = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "video/mp4",
  "video/webm",
] as const;

/** Throws what the person should read. */
export function meemFromFile(file: File): Meem {
  const mime = file.type.toLowerCase();
  if (!ACCEPTED_MEDIA.some((allowed) => allowed === mime)) {
    throw new Error("Use a JPEG, PNG, GIF, WebP, MP4 or WebM file.");
  }
  if (file.size > MAX_BYTES) {
    throw new Error("That file is over 10 MB. Try a smaller one.");
  }
  const kind = mime === "image/gif" ? "GIF" : "IMAGE";
  return { ...BLANK_MEEM, kind, mediaUrl: URL.createObjectURL(file) };
}

/** A first guess from the words themselves, so most people only have to agree with it. */
export function guessName(words: string): string {
  const line = words.split("\n")[0]?.trim() ?? "";
  if (line === "" || /^https?:/i.test(line)) {
    return "";
  }
  let name = "";
  for (const word of line.split(/\s+/)) {
    if (`${name} ${word}`.trim().length > 24) {
      break;
    }
    name = `${name} ${word}`.trim();
  }
  // A dash or comma left hanging by the cut looks like a mistake.
  name = name.replace(/[\s,;:–—-]+$/, "");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Little words that make a poor ticker on their own. */
const FILLER = new Set(
  "A AN AND ARE AS AT BE BEEN BETTER BUT BY CAN DO FOR FROM GET GOT HAS HAVE HE HER HIS I IF IN IS IT ITS JUST ME MORE MY NO NOT OF ON OR OUR SHE SO THAN THAT THE THEIR THEM THEN THEY THIS TO TOO UP US WAS WE WHAT WHEN WITH YOU YOUR".split(
    " ",
  ),
);

/**
 * A ticker from a name: its words run together when they fit in ten letters, otherwise its
 * longest word that is not filler. "One green candle" gives CANDLE, "pepe moon" gives PEPEMOON.
 */
export function guessSymbol(name: string): string {
  const words = name
    .toUpperCase()
    .split(/\s+/)
    .map((word) => word.replace(/[^A-Z0-9]/g, ""))
    .filter((word) => word !== "");
  const strong = words.filter((word) => !FILLER.has(word));
  const pool = strong.length > 0 ? strong : words;
  const joined = pool.join("");
  if (joined.length <= 10) {
    return joined;
  }
  const longest = pool.reduce((best, word) => (word.length > best.length ? word : best), "");
  return longest.slice(0, 10);
}

/** Accepts "acme.com" as well as a full link. Null when it is not a web address. */
export function webAddress(raw: string): string | null {
  const trimmed = raw.trim();
  const full = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  if (!URL.canParse(full)) {
    return null;
  }
  const url = new URL(full);
  return url.protocol === "https:" && url.hostname.includes(".") ? url.href : null;
}
