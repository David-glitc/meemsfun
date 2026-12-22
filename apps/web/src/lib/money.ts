/**
 * Dollars first, SOL second. Amounts stay whole numbers: lamports or token base units, dollars as
 * millionths of a dollar, and prices as 10^12 parts of a dollar. Text is the last step.
 */
import { queryOptions, useQuery } from "@tanstack/react-query";
import { formatSol, formatUnits } from "@/lib/format";

export const WSOL = "So11111111111111111111111111111111111111112";
export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";

const PRICE_PLACES = 12;
const TOKENS = "https://api.geckoterminal.com/api/v2/networks/solana/tokens/multi/";
/** The most addresses the feed takes at once. */
const PAGE = 30;

export type Token = {
  readonly mint: string;
  readonly symbol: string;
  readonly name: string;
  readonly decimals: number;
  readonly icon: string | null;
  /** Dollars for one whole token, in 10^12 parts. Null when nobody prices it. */
  readonly price: bigint | null;
};

type Json = Readonly<Record<string, unknown>>;
const isJson = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** "58.3290686055" to a whole number of parts, cutting what does not fit. Null for anything else. */
export function scaleDecimal(text: string, places: number): bigint | null {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  return match
    ? BigInt(`${match[1]}${(match[2] ?? "").slice(0, places).padEnd(places, "0")}`)
    : null;
}

export function parseTokens(body: unknown): readonly Token[] {
  const rows = isJson(body) && Array.isArray(body["data"]) ? body["data"].filter(isJson) : [];
  return rows.flatMap((row) => {
    const token = isJson(row["attributes"]) ? row["attributes"] : {};
    const { address, symbol, name, decimals, image_url: icon, price_usd: price } = token;
    if (
      typeof address !== "string" ||
      typeof symbol !== "string" ||
      typeof decimals !== "number" ||
      !Number.isInteger(decimals)
    ) {
      return [];
    }
    const scaled = typeof price === "string" ? scaleDecimal(price, PRICE_PLACES) : null;
    return [
      {
        mint: address,
        symbol: symbol.slice(0, 16),
        name: typeof name === "string" ? name.slice(0, 48) : symbol,
        decimals,
        icon: typeof icon === "string" && icon.startsWith("https://") ? icon : null,
        price: scaled !== null && scaled > 0n ? scaled : null,
      },
    ];
  });
}

export async function loadTokens(mints: readonly string[]): Promise<readonly Token[]> {
  const pages = Array.from({ length: Math.ceil(mints.length / PAGE) }, (_, i) =>
    mints.slice(i * PAGE, (i + 1) * PAGE),
  );
  const found = await Promise.all(
    pages.map(async (page) => {
      const reply = await fetch(`${TOKENS}${page.join(",")}`, {
        headers: { accept: "application/json" },
      });
      if (!reply.ok) {
        throw new Error("Prices did not load. Try again in a minute.");
      }
      return parseTokens(await reply.json());
    }),
  );
  return found.flat();
}

/** Millionths of a dollar. Null without a price. */
export function usdOf(amount: bigint, { price, decimals }: Pick<Token, "price" | "decimals">) {
  return price === null ? null : (amount * price) / 10n ** BigInt(decimals + PRICE_PLACES - 6);
}

/** How much of a token a number of dollars buys, rounded down. */
export function amountFor(usd: bigint, { price, decimals }: Pick<Token, "price" | "decimals">) {
  return price === null ? null : (usd * 10n ** BigInt(decimals + PRICE_PLACES - 6)) / price;
}

/** $0.42, $12.40, $1,240, $3.2M. Cuts, never rounds up. */
export function formatUsd(micro: bigint): string {
  const size = micro < 0n ? -micro : micro;
  const sign = micro < 0n ? "-" : "";
  if (size > 0n && size < 10_000n) {
    return `${sign}<$0.01`;
  }
  if (size >= 1_000_000_000_000n) {
    return `${sign}$${formatUnits(size, 12, 2)}M`;
  }
  if (size >= 1_000_000_000n) {
    return `${sign}$${formatUnits(size, 6, 0)}`;
  }
  const [whole = "0", cents = ""] = formatUnits(size, 6, 2).split(".");
  return `${sign}$${whole}${cents ? `.${cents.padEnd(2, "0")}` : ""}`;
}

const SOL_DECIMALS = 9;

export const solPriceQuery = queryOptions({
  queryKey: ["sol-price"],
  queryFn: async () => {
    const [sol] = await loadTokens([WSOL]);
    if (!sol?.price) {
      throw new Error("No SOL price right now.");
    }
    return sol.price;
  },
  staleTime: 60_000,
  refetchInterval: 120_000,
});

/** Null until there is a price. Everything that uses it then falls back to SOL. */
export function useSolPrice(): bigint | null {
  return useQuery(solPriceQuery).data ?? null;
}

export const lamportsToUsd = (lamports: bigint, price: bigint | null): bigint | null =>
  usdOf(lamports, { price, decimals: SOL_DECIMALS });

/** One line of text: dollars when we know the price, SOL when we don't. */
export function moneyText(lamports: bigint, price: bigint | null, signed = false): string {
  const usd = lamportsToUsd(lamports, price);
  const plus = signed && lamports > 0n ? "+" : "";
  return `${plus}${usd === null ? `${formatSol(lamports)} SOL` : formatUsd(usd)}`;
}
