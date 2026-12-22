"use client";

import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { DexChart } from "@/components/price-chart";
import { configQuery } from "@/lib/api";

/** The $MEEMS chart from DexScreener, shown only once the Worker publishes the official mint. */
export function MeemChart(): ReactNode {
  const mint = useQuery(configQuery).data?.meemMint;
  if (!mint) {
    return (
      <div
        className="chart-frame chart-placeholder"
        role="status"
      >
        <p className="quiet">The $MEEMS chart shows here once it launches.</p>
      </div>
    );
  }
  return (
    <>
      <DexChart
        pool={mint}
        name="$MEEMS"
        fallback={null}
      />
      <a
        className="text-link"
        href={`https://dexscreener.com/solana/${encodeURIComponent(mint)}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        Open on DexScreener
      </a>
    </>
  );
}
