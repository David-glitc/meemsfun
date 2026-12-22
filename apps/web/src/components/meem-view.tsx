"use client";

import { type ReactNode, useState } from "react";
import { safeMedia } from "@/lib/coins";
import type { Meem } from "@/lib/launchpad/types";

type MeemViewProps = {
  readonly meem: Meem;
  /** Names the picture for people who cannot see it. */
  readonly name: string;
  readonly size?: "wall" | "stage";
  readonly eager?: boolean;
};

function lengthOf(text: string): "short" | "medium" | "long" {
  return text.length < 60 ? "short" : text.length < 150 ? "medium" : "long";
}

/** The meem itself: words set as words, pictures at their own shape. Text is only ever text. */
export function MeemView({ meem, name, size = "wall", eager = false }: MeemViewProps): ReactNode {
  const media = safeMedia(meem.mediaUrl);
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const showMedia = media !== null && media !== brokenUrl;
  const byline = meem.authorName ?? (meem.authorHandle ? `@${meem.authorHandle}` : null);

  return (
    <div
      className="meem"
      data-size={size}
      data-kind={meem.kind}
    >
      {meem.text && (
        <blockquote
          className="meem-words"
          data-length={lengthOf(meem.text)}
        >
          <p>{meem.text}</p>
        </blockquote>
      )}
      {showMedia && (
        // biome-ignore lint/performance/noImgElement: creator media of unknown size, not optimisable at build time
        <img
          className="meem-media"
          src={media}
          alt={`${name} meem`}
          loading={eager ? "eager" : "lazy"}
          decoding="async"
          onError={() => setBrokenUrl(media)}
        />
      )}
      {!meem.text && !showMedia && (
        <p
          className="meem-words meem-nameonly"
          data-length="short"
        >
          {name}
        </p>
      )}
      {(meem.text || showMedia) && byline && (
        <p className="meem-byline">
          {byline}
          {meem.authorName && meem.authorHandle ? (
            <span className="quiet"> @{meem.authorHandle}</span>
          ) : null}
        </p>
      )}
    </div>
  );
}
