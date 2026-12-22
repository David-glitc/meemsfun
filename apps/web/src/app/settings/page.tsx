import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SettingsPage } from "@/components/settings-page";

export const metadata: Metadata = {
  title: "Preferences",
  description: "Choose what MEEMS tells you about and how your trades are sent.",
};

export default function Page(): ReactNode {
  return (
    <div className="page">
      <SettingsPage />
    </div>
  );
}
