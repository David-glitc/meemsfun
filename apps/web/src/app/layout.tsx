import type { Metadata, Viewport } from "next";
import { Onest } from "next/font/google";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { WalletProvider } from "@/components/privy-wallet";
import { QueryProvider } from "@/components/query-provider";
import "./globals.css";

const sans = Onest({ subsets: ["latin"], variable: "--font-sans-face", display: "swap" });

const SITE_URL = "https://meems.fun";
const SITE_TITLE = "MEEMS — Meemcoins on a clock";
const SITE_DESCRIPTION =
  "Turn any post into a meemcoin on a clock. When the run ends, the holders who stayed share the pot.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE_TITLE,
    template: "%s · MEEMS",
  },
  description: SITE_DESCRIPTION,
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/assets/meems-favicon.svg",
    apple: "/icons/apple-touch-icon.png",
  },
  openGraph: {
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    siteName: "MEEMS",
    type: "website",
    images: [
      {
        url: "/brand/meems-post.png",
        width: 1600,
        height: 900,
        alt: "MEEMS — Meemcoins on a clock",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: ["/brand/meems-post.png"],
  },
  robots: {
    index: true,
    follow: true,
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "MEEMS",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#060607",
};

/** Runs before anything is drawn, so a light page never flashes black first. See lib/theme.ts. */
const THEME_SCRIPT =
  'try{if(localStorage.getItem("meems-theme")===\'"light"\')document.documentElement.dataset.theme="light"}catch{}';

type RootLayoutProps = {
  readonly children: ReactNode;
};

export default function RootLayout({ children }: RootLayoutProps): ReactNode {
  return (
    <html
      lang="en"
      className={sans.variable}
      // The script below sets the theme before React starts.
      suppressHydrationWarning
    >
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: a constant string of ours */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <QueryProvider>
          <WalletProvider>
            <AppShell>{children}</AppShell>
          </WalletProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
