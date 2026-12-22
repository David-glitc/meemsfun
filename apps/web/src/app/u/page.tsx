import type { Metadata } from "next";
import { type ReactNode, Suspense } from "react";
import { ProfilePage } from "@/components/profile-page";
import { PageLoader } from "@/components/states";

export const metadata: Metadata = { title: "Profile" };

export default function Page(): ReactNode {
  return (
    <div className="page">
      <Suspense fallback={<PageLoader />}>
        <ProfilePage />
      </Suspense>
    </div>
  );
}
