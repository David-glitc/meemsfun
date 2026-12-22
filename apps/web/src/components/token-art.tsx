import type { ReactNode } from "react";
import type { ListedCoin } from "@/lib/coins";

type TokenArtCoin = Pick<ListedCoin, "mint" | "name" | "symbol">;

/** A stable pattern choice per mint, so a token's fallback art never changes between visits. */
export function tokenArtSeed(mint: string): number {
  let hash = 2_166_136_261;
  for (let i = 0; i < mint.length; i += 1) {
    hash ^= mint.charCodeAt(i);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

function cleanSymbol(symbol: string): string {
  const clean = symbol.replace(/[^a-z0-9]/gi, "").toUpperCase();
  return clean.length > 0 ? clean : "MEEM";
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/**
 * Deterministic cover art for a token with no creator media. It uses the ticker and mint as
 * material instead of borrowing unrelated clip-art, with eight mint-seeded plates that vary
 * colour, texture, typeface and placement. Thumbnails stay legible at 40px.
 */
export function TokenArt({
  coin,
  size = "thumb",
}: {
  readonly coin: TokenArtCoin;
  readonly size?: "thumb" | "poster";
}): ReactNode {
  const seed = tokenArtSeed(coin.mint);
  const symbol = cleanSymbol(coin.symbol);
  const glyph = size === "poster" ? `$${clip(symbol, 10)}` : symbol.slice(0, 2);
  const length =
    size === "poster"
      ? symbol.length <= 4
        ? "short"
        : symbol.length <= 7
          ? "medium"
          : "long"
      : "thumb";

  return (
    <span
      className="token-art"
      data-size={size}
      data-pattern={seed % 8}
      aria-hidden="true"
    >
      <span className="token-art-grid" />
      <span className="token-art-rule" />
      <span
        className="token-art-glyph"
        data-length={length}
      >
        {glyph}
      </span>
      {size === "poster" && (
        <span className="token-art-caption">
          <span className="token-art-name">{coin.name}</span>
          <span className="token-art-meta">MEEMS · Solana · {clip(symbol, 8)}</span>
        </span>
      )}
    </span>
  );
}
