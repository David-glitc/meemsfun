import type { ListedCoin } from "@/lib/coins";
import type { Coin } from "@/lib/launchpad/types";

/** The Solana code is heavy, so it loads the first time somebody asks for a quote or signs. */
export const loadSolana = () => import("@/lib/solana");

type Solana = Awaited<ReturnType<typeof loadSolana>>;
export type TradeQuote = Awaited<ReturnType<Solana["quoteCurveTrade"]>>;

/** Coins found outside the MEEMS API trade through Jupiter, which only needs the mint. */
export function tradableCoin(coin: ListedCoin): Coin {
  if (coin.source) {
    return coin.source;
  }
  const { liquidityUsd: _liquidity, source: _source, venue, poolAddress, ...rest } = coin;
  return {
    ...rest,
    venue: venue === "OTHER" ? "METEORA" : venue,
    cluster: "mainnet-beta",
    poolAddress: poolAddress ?? "",
  };
}

/** Waits for typing to settle; a newer keystroke aborts the older quote. */
export function settle(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, milliseconds);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });
}
