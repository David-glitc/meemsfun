import type { CSSProperties, ReactNode } from "react";

export type ToyName =
  | "frog"
  | "cat"
  | "dog"
  | "ghost"
  | "skull"
  | "crown"
  | "clock"
  | "gem"
  | "coin"
  | "dial";

/** One of the cast, rendered by design/cast. Decorative unless `alt` says otherwise. */
export function Toy({
  name,
  className = "toy",
  sizes = "(min-width: 900px) 28vw, 56vw",
  eager = false,
  alt = "",
  style,
}: {
  readonly name: ToyName;
  readonly className?: string;
  readonly sizes?: string;
  readonly eager?: boolean;
  readonly alt?: string;
  readonly style?: CSSProperties;
}): ReactNode {
  return (
    // biome-ignore lint/performance/noImgElement: static export, and both sizes are already made
    <img
      className={className}
      data-name={name}
      src={`/assets/cast/${name}-s.webp`}
      srcSet={`/assets/cast/${name}-s.webp 430w, /assets/cast/${name}.webp 860w`}
      sizes={sizes}
      width={860}
      height={860}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      draggable={false}
      style={style}
    />
  );
}
