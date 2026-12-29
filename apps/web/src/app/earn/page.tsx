import type { Metadata } from "next";
import type { ReactNode } from "react";
import { EarnPage } from "@/components/earn-page";

export const metadata: Metadata = {
  title: "Earn",
  description: "Earn from pots and creator fees now. $MEEMS staking is coming: join the whitelist.",
};

export default function Page(): ReactNode {
  return (
    <div className="page">
      <EarnPage />
    </div>
  );
}
