import type { Metadata } from "next";
import { type ReactNode, Suspense } from "react";
import { LaunchStudio } from "@/components/launch-studio";
import { PageLoader } from "@/components/states";

export const metadata: Metadata = {
  title: "Launch a Meemcoin",
  description:
    "Paste any post or drop media to launch a meemcoin with a countdown and a survival pot.",
};

export default function LaunchPage(): ReactNode {
  return (
    <div className="page launch-page">
      <Suspense fallback={<PageLoader />}>
        <LaunchStudio />
      </Suspense>
    </div>
  );
}
