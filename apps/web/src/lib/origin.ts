/**
 * Pure social-link origin classifier, icon descriptors, and tracked badge helpers.
 * No DOM, no React, no network calls.
 */

export type OriginId =
  | "x"
  | "tiktok"
  | "instagram"
  | "reddit"
  | "youtube"
  | "facebook"
  | "threads"
  | "bluesky"
  | "farcaster"
  | "telegram"
  | "other"
  | "upload";

export type OriginIconDescriptor = {
  readonly viewBox: string;
  readonly paths: readonly string[];
  readonly stroke?: boolean;
};

export type OriginMeta = {
  readonly id: OriginId;
  readonly label: string;
  readonly shortLabel: string;
  readonly accent: string;
  readonly icon: OriginIconDescriptor;
};

export type ClassifiedOrigin = OriginMeta & {
  readonly url: string | null;
  readonly host: string | null;
};

export type MediaBadgeType = "IMAGE" | "GIF" | "VIDEO" | "POST" | "RATIO";

export type TrackedBadgeKind =
  | "origin"
  | "mediaType"
  | "postAge"
  | "creatorWallet"
  | "runTier"
  | "restreamCount"
  | "isKing"
  | "survivorCount";

export type TrackedBadgeTone = "neutral" | "accent" | "live" | "gold";

export type TrackedBadge = {
  readonly kind: TrackedBadgeKind;
  readonly label: string;
  readonly value: string;
  readonly tone: TrackedBadgeTone;
  readonly originId?: OriginId;
};

export type TrackedBadgeInput = {
  readonly sourceUrl?: string | null;
  readonly origin?: OriginId | null;
  readonly mediaType?: MediaBadgeType | string | null;
  readonly postAgeSeconds?: number | null;
  readonly postCreatedAt?: number | null;
  readonly nowSeconds?: number;
  readonly creatorWallet?: string | null;
  readonly runTier?: string | null;
  readonly restreamCount?: number | null;
  readonly isKing?: boolean | null;
  readonly survivorCount?: number | null;
};

export const ORIGIN_META: Readonly<Record<OriginId, OriginMeta>> = {
  x: {
    id: "x",
    label: "X",
    shortLabel: "X",
    accent: "#f4f4f5",
    icon: {
      viewBox: "0 0 16 16",
      paths: [
        "M12.6 1.5h2.2L9.9 7.1l5.7 7.4h-4.5l-3.5-4.6-4 4.6H1.4l5.2-5.9L1.1 1.5h4.6l3.2 4.2 3.7-4.2Zm-.8 11.7h1.2L5 2.7H3.7l8.1 10.5Z",
      ],
    },
  },
  tiktok: {
    id: "tiktok",
    label: "TikTok",
    shortLabel: "TikTok",
    accent: "#25f4ee",
    icon: {
      viewBox: "0 0 16 16",
      paths: [
        "M10.4 1.5h2.1c.2 1.6 1.2 2.8 2.5 3.2v2.1c-1 0-1.9-.3-2.6-.8v4.6a4.4 4.4 0 1 1-4.4-4.4c.3 0 .6 0 .9.1v2.2a2.2 2.2 0 1 0 1.5 2.1V1.5Z",
      ],
    },
  },
  instagram: {
    id: "instagram",
    label: "Instagram",
    shortLabel: "IG",
    accent: "#f77737",
    icon: {
      viewBox: "0 0 16 16",
      stroke: true,
      paths: [
        "M4.5 2h7A2.5 2.5 0 0 1 14 4.5v7a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 2 11.5v-7A2.5 2.5 0 0 1 4.5 2Z",
        "M8 5.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2Z",
        "M11.6 4.4h.01",
      ],
    },
  },
  reddit: {
    id: "reddit",
    label: "Reddit",
    shortLabel: "Reddit",
    accent: "#ff4500",
    icon: {
      viewBox: "0 0 16 16",
      stroke: true,
      paths: [
        "M14 8.5c0-.9-.7-1.6-1.6-1.6-.4 0-.8.2-1.1.4-1-.7-2.2-1.1-3.3-1.1s-2.3.4-3.3 1.1c-.3-.2-.7-.4-1.1-.4-.9 0-1.6.7-1.6 1.6 0 .6.4 1.2.9 1.4 0 .2-.1.4-.1.6 0 2 2.3 3.6 5.2 3.6s5.2-1.6 5.2-3.6c0-.2 0-.4-.1-.6.5-.2.9-.8.9-1.4Z",
        "M8 6.2 9 2.5l2.5.6",
        "M6 9.5h.01M10 9.5h.01M6.2 11.6c.5.4 1.1.6 1.8.6s1.3-.2 1.8-.6",
      ],
    },
  },
  youtube: {
    id: "youtube",
    label: "YouTube",
    shortLabel: "YT",
    accent: "#ff2d2d",
    icon: {
      viewBox: "0 0 16 16",
      paths: [
        "M14.7 4.6a1.9 1.9 0 0 0-1.3-1.3C12.2 3 8 3 8 3s-4.2 0-5.4.3a1.9 1.9 0 0 0-1.3 1.3C1 5.8 1 8 1 8s0 2.2.3 3.4a1.9 1.9 0 0 0 1.3 1.3C3.8 13 8 13 8 13s4.2 0 5.4-.3a1.9 1.9 0 0 0 1.3-1.3C15 10.2 15 8 15 8s0-2.2-.3-3.4ZM6.6 10.1V5.9L10.3 8l-3.7 2.1Z",
      ],
    },
  },
  facebook: {
    id: "facebook",
    label: "Facebook",
    shortLabel: "FB",
    accent: "#1877f2",
    icon: {
      viewBox: "0 0 16 16",
      paths: [
        "M9.4 14.5V8.6h2l.3-2.3H9.4V4.8c0-.7.2-1.1 1.1-1.1h1.3V1.6c-.2 0-1-.1-1.9-.1-1.9 0-3.1 1.1-3.1 3.2v1.6H4.7v2.3h2.1v5.9h2.6Z",
      ],
    },
  },
  threads: {
    id: "threads",
    label: "Threads",
    shortLabel: "Threads",
    accent: "#e4e4e7",
    icon: {
      viewBox: "0 0 16 16",
      stroke: true,
      paths: [
        "M10.5 7.5c-.2-1.4-1.1-2.2-2.5-2.2-1.2 0-2 .6-2.3 1.5",
        "M10.6 7.8c.2 1.8-.9 3.1-2.6 3.1-1.3 0-2.3-.7-2.3-1.7 0-1 .9-1.7 2.2-1.7 1.1 0 2 .3 2.7.9.6.5.9 1.2.9 2.1",
        "M13.2 8.2A5.3 5.3 0 1 1 8 2.5c2.5 0 4.5 1.3 5 3.4",
      ],
    },
  },
  bluesky: {
    id: "bluesky",
    label: "Bluesky",
    shortLabel: "Bluesky",
    accent: "#1185fe",
    icon: {
      viewBox: "0 0 16 16",
      paths: [
        "M3.8 2.6C5.6 4 7.5 6.8 8 8c.5-1.2 2.4-4 4.2-5.4 1.3-1 2.8-1.7 2.8.4 0 .4-.2 3.5-.4 4-.5 1.7-2.2 2.1-3.8 1.8 2.7.5 3.4 2 1.9 3.5-2.8 2.9-4-.7-4.4-1.7-.1-.2-.2-.3-.3-.3s-.2.1-.3.3c-.4 1-1.6 4.6-4.4 1.7-1.5-1.5-.8-3 1.9-3.5-1.6.3-3.3-.1-3.8-1.8-.2-.5-.4-3.6-.4-4 0-2.1 1.5-1.4 2.8-.4Z",
      ],
    },
  },
  farcaster: {
    id: "farcaster",
    label: "Farcaster",
    shortLabel: "FC",
    accent: "#8a63d2",
    icon: {
      viewBox: "0 0 16 16",
      paths: [
        "M3.2 2.2h9.6v2.1h1.2v1.4h-.8v7.6h.8v.9h-3.4v-.9h.7V9.4a3.3 3.3 0 0 0-6.6 0v3.9h.7v.9H2v-.9h.8V5.7H2V4.3h1.2V2.2Z",
      ],
    },
  },
  telegram: {
    id: "telegram",
    label: "Telegram",
    shortLabel: "TG",
    accent: "#29a9eb",
    icon: {
      viewBox: "0 0 16 16",
      paths: [
        "M14.3 2.5 1.8 7.3c-.8.3-.8.9-.1 1.1l3.2 1 1.2 3.8c.2.4.4.5.8.2l1.8-1.5 3.3 2.4c.6.3 1 .2 1.2-.5l2.1-10.1c.2-.9-.3-1.4-1-1.2Zm-8.5 7.2 6.1-3.8-4.7 4.6-.2 2-.9-2.8h-.3Z",
      ],
    },
  },
  other: {
    id: "other",
    label: "Web Link",
    shortLabel: "Link",
    accent: "#a1a1aa",
    icon: {
      viewBox: "0 0 16 16",
      stroke: true,
      paths: [
        "M6.5 9.5 9.5 6.5",
        "M5.6 11.4a2.8 2.8 0 0 1-1-4.8l1.6-1.6a2.8 2.8 0 0 1 4 4",
        "M10.4 4.6a2.8 2.8 0 0 1 1 4.8l-1.6 1.6a2.8 2.8 0 0 1-4-4",
      ],
    },
  },
  upload: {
    id: "upload",
    label: "Direct Upload",
    shortLabel: "Upload",
    accent: "#c6f135",
    icon: {
      viewBox: "0 0 16 16",
      stroke: true,
      paths: [
        "M8 10.5V2.8",
        "M4.8 5.8 8 2.6l3.2 3.2",
        "M2.5 10.5v2a1.5 1.5 0 0 0 1.5 1.5h8a1.5 1.5 0 0 0 1.5-1.5v-2",
      ],
    },
  },
};

const ORIGIN_DOMAINS: readonly { readonly id: OriginId; readonly domains: readonly string[] }[] = [
  {
    id: "x",
    domains: ["x.com", "twitter.com", "fxtwitter.com", "vxtwitter.com", "fixupx.com", "t.co"],
  },
  { id: "tiktok", domains: ["tiktok.com"] },
  { id: "instagram", domains: ["instagram.com", "instagr.am"] },
  { id: "reddit", domains: ["reddit.com", "redd.it"] },
  { id: "youtube", domains: ["youtube.com", "youtu.be", "youtube-nocookie.com"] },
  { id: "facebook", domains: ["facebook.com", "fb.com", "fb.watch"] },
  { id: "threads", domains: ["threads.net", "threads.com"] },
  { id: "bluesky", domains: ["bsky.app", "bsky.social"] },
  { id: "farcaster", domains: ["warpcast.com", "farcaster.xyz"] },
  { id: "telegram", domains: ["t.me", "telegram.me", "telegram.org"] },
];

const BARE_URL_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9-]+)+(?:[/?#]\S*)?$/i;

function matchesDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function parseCandidateUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (trimmed === "" || /\s/.test(trimmed)) {
    return null;
  }
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : BARE_URL_RE.test(trimmed)
      ? `https://${trimmed}`
      : null;
  if (!candidate || !URL.canParse(candidate)) {
    return null;
  }
  const parsed = new URL(candidate);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }
  if (!parsed.hostname?.includes(".")) {
    return null;
  }
  return parsed;
}

export function getOriginMeta(id: OriginId): OriginMeta {
  return ORIGIN_META[id];
}

export function originLabel(id: OriginId): string {
  return ORIGIN_META[id].label;
}

export function originIcon(id: OriginId): OriginIconDescriptor {
  return ORIGIN_META[id].icon;
}

/**
 * Classifies any pasted social URL (or empty/non-URL input) into a known origin.
 * Returns `upload` when no URL is present.
 */
export function classifyOrigin(input: string | null | undefined): ClassifiedOrigin {
  if (typeof input !== "string") {
    return { ...ORIGIN_META.upload, url: null, host: null };
  }
  const parsed = parseCandidateUrl(input);
  if (!parsed) {
    return { ...ORIGIN_META.upload, url: null, host: null };
  }
  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  for (const entry of ORIGIN_DOMAINS) {
    if (entry.domains.some((domain) => matchesDomain(host, domain))) {
      return { ...ORIGIN_META[entry.id], url: parsed.href, host };
    }
  }
  return { ...ORIGIN_META.other, url: parsed.href, host };
}

/* ---------- Tracked badge helpers ---------- */

const RUN_TIER_LABELS: Readonly<Record<string, string>> = {
  FLASH: "15m Flash",
  SPRINT: "1h Sprint",
  MARATHON: "6h Marathon",
  DAY: "24h Day",
};

const MEDIA_TYPE_LABELS: Readonly<Record<string, string>> = {
  IMAGE: "Image",
  GIF: "GIF",
  VIDEO: "Video",
  POST: "Post",
  RATIO: "Ratio",
};

export function formatOriginBadge(originOrUrl: OriginId | string | null | undefined): TrackedBadge {
  const isKnownId = typeof originOrUrl === "string" && Object.hasOwn(ORIGIN_META, originOrUrl);
  const meta = isKnownId ? ORIGIN_META[originOrUrl as OriginId] : classifyOrigin(originOrUrl);
  return {
    kind: "origin",
    label: "Origin",
    value: meta.label,
    tone: meta.id === "upload" ? "neutral" : "accent",
    originId: meta.id,
  };
}

export function formatMediaTypeBadge(
  mediaType: MediaBadgeType | string | null | undefined,
): TrackedBadge | null {
  if (!mediaType) {
    return null;
  }
  const key = mediaType.trim().toUpperCase();
  if (!key) {
    return null;
  }
  return {
    kind: "mediaType",
    label: "Media",
    value: MEDIA_TYPE_LABELS[key] ?? mediaType.trim(),
    tone: "neutral",
  };
}

export function formatPostAgeBadge(ageSeconds: number | null | undefined): TrackedBadge | null {
  if (typeof ageSeconds !== "number" || !Number.isFinite(ageSeconds) || ageSeconds < 0) {
    return null;
  }
  const whole = Math.floor(ageSeconds);
  let value: string;
  if (whole < 60) {
    value = `${whole}s old`;
  } else if (whole < 3_600) {
    value = `${Math.floor(whole / 60)}m old`;
  } else if (whole < 86_400) {
    value = `${Math.floor(whole / 3_600)}h old`;
  } else {
    value = `${Math.floor(whole / 86_400)}d old`;
  }
  return {
    kind: "postAge",
    label: "Post age",
    value,
    tone: "neutral",
  };
}

export function formatCreatorWalletBadge(wallet: string | null | undefined): TrackedBadge | null {
  const trimmed = wallet?.trim() ?? "";
  if (!trimmed) {
    return null;
  }
  const shortened = trimmed.length > 10 ? `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}` : trimmed;
  return {
    kind: "creatorWallet",
    label: "Creator",
    value: shortened,
    tone: "neutral",
  };
}

export function formatRunTierBadge(runTier: string | null | undefined): TrackedBadge | null {
  const trimmed = runTier?.trim() ?? "";
  if (!trimmed) {
    return null;
  }
  const key = trimmed.toUpperCase();
  return {
    kind: "runTier",
    label: "Run",
    value: RUN_TIER_LABELS[key] ?? trimmed,
    tone: "live",
  };
}

export function formatRestreamCountBadge(
  restreamCount: number | null | undefined,
): TrackedBadge | null {
  if (typeof restreamCount !== "number" || !Number.isFinite(restreamCount) || restreamCount <= 0) {
    return null;
  }
  const count = Math.floor(restreamCount);
  return {
    kind: "restreamCount",
    label: "Restreams",
    value: count === 1 ? "1 restream" : `${count} restreams`,
    tone: "accent",
  };
}

export function formatKingBadge(isKing: boolean | null | undefined): TrackedBadge | null {
  if (isKing !== true) {
    return null;
  }
  return {
    kind: "isKing",
    label: "Status",
    value: "King",
    tone: "gold",
  };
}

export function formatSurvivorCountBadge(
  survivorCount: number | null | undefined,
): TrackedBadge | null {
  if (typeof survivorCount !== "number" || !Number.isFinite(survivorCount) || survivorCount < 0) {
    return null;
  }
  const count = Math.floor(survivorCount);
  return {
    kind: "survivorCount",
    label: "Survivors",
    value: count === 1 ? "1 survivor" : `${count} survivors`,
    tone: count > 0 ? "live" : "neutral",
  };
}

export function buildTrackedBadges(input: TrackedBadgeInput): readonly TrackedBadge[] {
  const badges: TrackedBadge[] = [];
  if (input.origin !== undefined || input.sourceUrl !== undefined) {
    badges.push(formatOriginBadge(input.origin ?? input.sourceUrl));
  }
  const media = formatMediaTypeBadge(input.mediaType);
  if (media) {
    badges.push(media);
  }
  const ageSeconds =
    input.postAgeSeconds !== undefined && input.postAgeSeconds !== null
      ? input.postAgeSeconds
      : input.postCreatedAt !== undefined &&
          input.postCreatedAt !== null &&
          input.nowSeconds !== undefined
        ? Math.max(0, input.nowSeconds - input.postCreatedAt)
        : null;
  const age = formatPostAgeBadge(ageSeconds);
  if (age) {
    badges.push(age);
  }
  const creator = formatCreatorWalletBadge(input.creatorWallet);
  if (creator) {
    badges.push(creator);
  }
  const runTier = formatRunTierBadge(input.runTier);
  if (runTier) {
    badges.push(runTier);
  }
  const restreams = formatRestreamCountBadge(input.restreamCount);
  if (restreams) {
    badges.push(restreams);
  }
  const king = formatKingBadge(input.isKing);
  if (king) {
    badges.push(king);
  }
  const survivors = formatSurvivorCountBadge(input.survivorCount);
  if (survivors) {
    badges.push(survivors);
  }
  return badges;
}
