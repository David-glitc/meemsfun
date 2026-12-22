import type { ReactNode } from "react";
import { safeMedia } from "@/lib/coins";

/** Three rounded peaks, cut from the same curve as the M in the logo. */
export function Crown({ title }: { readonly title?: string }): ReactNode {
  return (
    <svg
      className="crown"
      viewBox="0 0 24 16"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <path d="M3 14.6C1.7 9.6 1.5 5.2 3 3.2C4.9 5.8 6.9 7.7 8.6 7.4C10.1 7.1 11 4 12 1.2C13 4 13.9 7.1 15.4 7.4C17.1 7.7 19.1 5.8 21 3.2C22.5 5.2 22.3 9.6 21 14.6C15 13.3 9 13.3 3 14.6Z" />
    </svg>
  );
}

function seedOf(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  }
  return hash >>> 0;
}

export const GENERATED_AVATARS = [
  "/assets/avatars/frog.svg",
  "/assets/avatars/cat.svg",
  "/assets/avatars/bull.svg",
  "/assets/avatars/bear.svg",
  "/assets/avatars/ghost.svg",
  "/assets/avatars/candle.svg",
  "/assets/avatars/moon.svg",
  "/assets/avatars/egg.svg",
  "/assets/avatars/coin.svg",
  "/assets/avatars/crt.svg",
  "/assets/avatars/floppy.svg",
  "/assets/avatars/grave.svg",
] as const;

export function defaultAvatarFor(wallet: string): string {
  const index = seedOf(wallet) % GENERATED_AVATARS.length;
  return GENERATED_AVATARS[index] ?? GENERATED_AVATARS[0];
}

type FaceProps = {
  readonly wallet: string;
  readonly avatarUrl?: string | null;
  readonly size?: "small" | "medium" | "large";
};

/** Their picture, or a deterministic generated art avatar for their wallet. */
export function Face({ wallet, avatarUrl = null, size = "small" }: FaceProps): ReactNode {
  const picture = safeMedia(avatarUrl);
  // Profiles saved before the avatars had their own drawings still point at the stickers.
  const src = picture?.replace(/^\/assets\/art\//, "/assets/avatars/") ?? defaultAvatarFor(wallet);
  return (
    // biome-ignore lint/performance/noImgElement: user avatar or static SVG art
    <img
      className="face"
      data-size={size}
      src={src}
      alt=""
      loading="lazy"
    />
  );
}

/** Stacked copies of one seal give it an edge, so it looks like a coin when it turns. */
const EDGE = [0, 1, 2, 3, 4, 5] as const;
const SEAL =
  "M22.0 4.4Q28.5 -2.3 30.8 6.8Q39.8 4.2 37.2 13.2Q46.3 15.5 39.6 22.0Q46.3 28.5 37.2 30.8Q39.8 39.8 30.8 37.2Q28.5 46.3 22.0 39.6Q15.5 46.3 13.2 37.2Q4.2 39.8 6.8 30.8Q-2.3 28.5 4.4 22.0Q-2.3 15.5 6.8 13.2Q4.2 4.2 13.2 6.8Q15.5 -2.3 22.0 4.4Z";

/** For people who proved their X account by signing in with it. Never shown for a typed-in name. */
export function GoldCheck({ handle }: { readonly handle: string }): ReactNode {
  return (
    <span
      className="gold-check"
      role="img"
      aria-label={`Verified: @${handle} on X`}
      title={`Verified: @${handle} on X`}
    >
      <span className="gold-check-turn">
        {EDGE.map((layer) => (
          <svg
            key={layer}
            viewBox="0 0 44 44"
            data-face={layer === EDGE.length - 1}
            aria-hidden="true"
          >
            <path d={SEAL} />
            {layer === EDGE.length - 1 && (
              <path
                className="gold-check-tick"
                d="M14 22.8l5.6 5.6L30.4 16.6"
              />
            )}
          </svg>
        ))}
      </span>
    </span>
  );
}
