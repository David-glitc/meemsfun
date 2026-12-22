import type { Metadata } from "next";
import { type ReactNode, Suspense } from "react";
import { Feed } from "@/components/feed";
import { PageLoader } from "@/components/states";

export const metadata: Metadata = {
  title: "Live Wall",
  description:
    "Live Solana meemcoins with real volume, sorted by what the market is doing. Anything launched on MEEMS is on a clock.",
};

export default function MarketsPage(): ReactNode {
  return (
    <div className="page page-app">
      <header className="page-intro">
        <h1>Live Wall</h1>
        <p>
          What people are trading right now. Anything launched here is on a clock, and trading
          closes at zero.
        </p>
      </header>
      <Suspense fallback={<PageLoader />}>
        <Feed />
      </Suspense>
    </div>
  );
}
