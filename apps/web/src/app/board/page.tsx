import type { Metadata } from "next";
import { type ReactNode, Suspense } from "react";
import { Board } from "@/components/board";
import { PageLoader } from "@/components/states";

export const metadata: Metadata = {
  title: "Kings & Survivors",
  description:
    "The wallets that actually held to zero. Real Survivors, longest holds, Kings, traders, and creators — zero invented numbers.",
};

export default function BoardPage(): ReactNode {
  return (
    <div className="page">
      <Suspense fallback={<PageLoader />}>
        <Board />
      </Suspense>
    </div>
  );
}
