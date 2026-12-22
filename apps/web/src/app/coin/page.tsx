import type { Metadata } from "next";
import { type ReactNode, Suspense } from "react";
import { CoinPage } from "@/components/coin-page";
import { PageLoader } from "@/components/states";

export const metadata: Metadata = { title: "Coin" };

export default function Page(): ReactNode {
  return (
    <div className="page">
      <Suspense fallback={<PageLoader />}>
        <CoinPage />
      </Suspense>
    </div>
  );
}
