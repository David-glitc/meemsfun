import { readFileSync } from "node:fs";

/**
 * The sign-in app id is public and lives once, in wrangler.jsonc (PRIVY_APP_ID). The static
 * build needs it too: without it the site ships with wallet-extension sign-in only, and
 * Google, X and email sign-in silently disappear. NEXT_PUBLIC_PRIVY_APP_ID still overrides.
 */
function privyAppId() {
  const wrangler = readFileSync(new URL("./wrangler.jsonc", import.meta.url), "utf8");
  const found = /"PRIVY_APP_ID":\s*"([^"]*)"/.exec(wrangler)?.[1] ?? "";
  const id = process.env.NEXT_PUBLIC_PRIVY_APP_ID || found;
  if (!id) {
    throw new Error("PRIVY_APP_ID is empty in wrangler.jsonc; sign-in would ship without Privy.");
  }
  return id;
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  transpilePackages: ["@meems/protocol"],
  images: {
    unoptimized: true,
  },
  env: {
    NEXT_PUBLIC_PRIVY_APP_ID: privyAppId(),
  },
};

export default nextConfig;
