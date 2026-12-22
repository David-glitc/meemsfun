import type { ReactNode } from "react";

type StickerProps = {
  readonly name: string;
  readonly size?: number;
  readonly alt?: string;
  readonly className?: string;
};

/** One character from the MEEMS sticker set (source: design/art/build.py). */
export function Sticker({ name, size = 120, alt = "", className = "" }: StickerProps): ReactNode {
  return (
    // biome-ignore lint/performance/noImgElement: small static SVG, nothing for next/image to optimise
    <img
      src={`/assets/art/${name}.svg`}
      alt={alt}
      width={size}
      height={size}
      className={`sticker ${className}`}
    />
  );
}
