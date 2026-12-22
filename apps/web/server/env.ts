/** Bindings, configuration and the small slice of the Workers runtime types we use. */
import type { CurveTier } from "@meems/protocol/launchpad";
import type { Cluster, PublicConfig } from "../src/lib/launchpad/types.ts";
import { isAddress } from "./http.ts";

type Fetcher = { fetch(request: Request): Promise<Response> };

export type Env = {
  readonly ASSETS: Fetcher;
  readonly LAUNCHPAD: {
    idFromName(name: string): unknown;
    get(id: unknown): Fetcher;
  };
  readonly SOLANA_CLUSTER?: string;
  readonly MEEMS_TREASURY_VAULT?: string;
  readonly MEEMS_DBC_QUICK?: string;
  readonly MEEMS_DBC_STANDARD?: string;
  readonly MEEMS_DBC_HIGH?: string;
  /** D21: the deployed expiry hook program, and the Token-2022 curve config that names it. */
  readonly MEEMS_HOOK_PROGRAM?: string;
  readonly MEEMS_DBC_HOOK?: string;
  readonly MEEM_MINT?: string;
  readonly LAUNCHES_OPEN?: string;
  /** The public id of the sign-in app. Without it nobody can prove an X account. */
  readonly PRIVY_APP_ID?: string;
  /** The treasury vault's wrapped SOL token account. It must exist before this is set. */
  readonly SWAP_FEE_ACCOUNT?: string;
  /** Secrets. */
  readonly SOLANA_RPC_URL?: string;
  readonly JUPITER_API_KEY?: string;
  readonly ADMIN_TOKEN?: string;
  /** Optional Discord or Slack webhook told when a service goes down or comes back. */
  readonly ALERT_WEBHOOK?: string;
  readonly ANALYTICS?: {
    writeDataPoint(point: {
      readonly indexes: readonly string[];
      readonly blobs: readonly string[];
      readonly doubles: readonly number[];
    }): void;
  };
};

export type Config = PublicConfig & {
  readonly rpcUrls: readonly string[];
  readonly swapFeeAccount: string | null;
  readonly privyAppId: string | null;
};

const PUBLIC_RPC: Readonly<Record<Cluster, readonly string[]>> = {
  devnet: ["https://api.devnet.solana.com"],
  // Public endpoints rate-limit separately. Own reads race them and keep the first valid answer;
  // the first URL is also the primary for the browser proxy and health check.
  "mainnet-beta": [
    "https://solana-rpc.publicnode.com",
    "https://api.mainnet-beta.solana.com",
    "https://api.zan.top/solana-mainnet",
    "https://solana-mainnet.gateway.tatum.io",
  ],
};

const addressOrNull = (value: string | undefined): string | null =>
  isAddress(value) ? value : null;

export function readConfig(env: Omit<Env, "ASSETS" | "LAUNCHPAD" | "ANALYTICS">): Config {
  const cluster: Cluster = env.SOLANA_CLUSTER === "mainnet-beta" ? "mainnet-beta" : "devnet";
  const treasuryVault = addressOrNull(env.MEEMS_TREASURY_VAULT);
  const dbcConfigs: Record<CurveTier, string | null> = {
    QUICK: addressOrNull(env.MEEMS_DBC_QUICK),
    STANDARD: addressOrNull(env.MEEMS_DBC_STANDARD),
    HIGH: addressOrNull(env.MEEMS_DBC_HIGH),
  };
  const configured =
    treasuryVault !== null && Object.values(dbcConfigs).every((config) => config !== null);
  return {
    cluster,
    treasuryVault,
    dbcConfigs,
    launchesOpen: configured && (cluster === "devnet" || env.LAUNCHES_OPEN === "true"),
    externalTradingOpen: cluster === "mainnet-beta",
    meemMint: addressOrNull(env.MEEM_MINT),
    hook: hookOf(env),
    rpcUrls: env.SOLANA_RPC_URL
      ? [env.SOLANA_RPC_URL, ...PUBLIC_RPC[cluster]]
      : PUBLIC_RPC[cluster],
    swapFeeAccount: addressOrNull(env.SWAP_FEE_ACCOUNT),
    privyAppId: env.PRIVY_APP_ID || null,
  };
}

function hookOf(env: Pick<Env, "MEEMS_HOOK_PROGRAM" | "MEEMS_DBC_HOOK">): Config["hook"] {
  const program = addressOrNull(env.MEEMS_HOOK_PROGRAM);
  const config = addressOrNull(env.MEEMS_DBC_HOOK);
  return program && config ? { program, config } : null;
}

export function publicConfig(config: Config): PublicConfig {
  const { rpcUrls: _rpc, swapFeeAccount: _fee, privyAppId: _app, ...open } = config;
  return open;
}
