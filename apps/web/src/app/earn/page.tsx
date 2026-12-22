import type { Metadata } from "next";
import type { ReactNode } from "react";
import { EarnPage } from "@/components/earn-page";

export const metadata: Metadata = {
  title: "Earn",
  description:
    "$MEEMS staking is coming. Get on the whitelist, or earn now by holding a meemcoin to zero.",
};

export default function Page(): ReactNode {
  return (
    <div className="page">
      <EarnPage />
    </div>
  );
}
