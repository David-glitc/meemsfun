/**
 * Meteora DLMM & DAMM v2 Solana pool configuration and RPC helper.
 * Supports both Solana Devnet (using Sparta Beta USDC mint for launch-day testing)
 * and Solana Mainnet-Beta (USDC / WSOL quote assets).
 */

export type SolanaCluster = "devnet" | "mainnet-beta";

export type MeteoraPoolEngine = "DAMM_V2" | "DLMM";

export const METEORA_PROGRAMS = {
  DLMM: "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo",
  DAMM_V2: "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG",
} as const;

export const SOLANA_QUOTE_MINTS = {
  devnet: {
    USDC: "4F6PM96JJxngmHnZLBh9n58RH4aTVNWvDs2nuwrT5BP7",
    WSOL: "So11111111111111111111111111111111111111112",
  },
  "mainnet-beta": {
    USDC: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    WSOL: "So11111111111111111111111111111111111111112",
  },
} as const;

export const SOLANA_RPC_URLS: Record<SolanaCluster, string> = {
  devnet: process.env["SOLANA_DEVNET_RPC"] ?? "https://api.devnet.solana.com",
  "mainnet-beta": process.env["SOLANA_MAINNET_RPC"] ?? "https://api.mainnet-beta.solana.com",
};

export type MeteoraPoolBlueprint = {
  readonly cluster: SolanaCluster;
  readonly engine: MeteoraPoolEngine;
  readonly programId: string;
  readonly baseMint: string;
  readonly quoteMint: string;
  readonly binStepBps: number;
  readonly baseFeeBps: number;
  readonly activationType: "timestamp";
  readonly expiryUnix: number;
  readonly custodyModel: "SERVER_MANAGED";
  readonly explorerPoolUrl: string;
};

/** Builds a deterministic Meteora DLMM / DAMM v2 pool creation blueprint for a market. */
export function buildMeteoraPoolBlueprint(params: {
  readonly cluster: SolanaCluster;
  readonly engine: MeteoraPoolEngine;
  readonly baseMint: string;
  readonly poolAddress: string;
  readonly expiryUnix: number;
}): MeteoraPoolBlueprint {
  const clusterQuery = params.cluster === "devnet" ? "?cluster=devnet" : "";
  return {
    cluster: params.cluster,
    engine: params.engine,
    programId: METEORA_PROGRAMS[params.engine],
    baseMint: params.baseMint,
    quoteMint: SOLANA_QUOTE_MINTS[params.cluster].USDC,
    binStepBps: params.engine === "DLMM" ? 25 : 0,
    baseFeeBps: 300,
    activationType: "timestamp",
    expiryUnix: params.expiryUnix,
    custodyModel: "SERVER_MANAGED",
    explorerPoolUrl: `https://explorer.solana.com/address/${params.poolAddress}${clusterQuery}`,
  };
}

/** Queries current Solana slot via JSON-RPC to confirm live cluster reachability. */
export async function fetchSolanaSlot(
  cluster: SolanaCluster,
): Promise<{ readonly ok: boolean; readonly slot: number | null; readonly rpc: string }> {
  const rpc = SOLANA_RPC_URLS[cluster];
  try {
    const res = await fetch(rpc, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSlot" }),
      signal: AbortSignal.timeout(3_500),
    });
    const data = (await res.json()) as { readonly result?: number };
    return { ok: typeof data.result === "number", slot: data.result ?? null, rpc };
  } catch {
    return { ok: false, slot: null, rpc };
  }
}
