/**
 * Who made a coin launched on Meteora, and what its creator has earned in fees, read from the pool
 * account itself. Works for any Meteora coin, not only ones launched here.
 */
import { CpAmm } from "@meteora-ag/cp-amm-sdk";
import { DynamicBondingCurveClient } from "@meteora-ag/dynamic-bonding-curve-sdk";
import { PublicKey } from "@solana/web3.js";
import { queryOptions } from "@tanstack/react-query";
import { getConnection } from "./rpc.ts";

export type CreatorFacts = {
  readonly creator: string;
  /** Creator fees in lamports of SOL, claimed and not, while the coin is on its curve. */
  readonly earnedLamports: bigint | null;
  readonly unclaimedLamports: bigint | null;
};

const asBig = (value: { toString(): string }): bigint => BigInt(value.toString());

async function readCreator(pool: string, graduated: boolean): Promise<CreatorFacts | null> {
  const connection = getConnection();
  const address = new PublicKey(pool);
  if (graduated) {
    const state = await new CpAmm(connection).fetchPoolState(address);
    return { creator: state.creator.toBase58(), earnedLamports: null, unclaimedLamports: null };
  }
  const client = new DynamicBondingCurveClient(connection, "confirmed");
  const found = await client.state.getPool(address);
  if (!found) {
    return null;
  }
  const split = await client.state.getPoolFeeBreakdown(address);
  return {
    creator: found.poolState.creator.toBase58(),
    earnedLamports: asBig(split.creator.totalQuoteFee),
    unclaimedLamports: asBig(split.creator.unclaimedQuoteFee),
  };
}

export const creatorQuery = (pool: string | null, graduated: boolean) =>
  queryOptions({
    queryKey: ["creator", pool, graduated],
    queryFn: () => (pool ? readCreator(pool, graduated) : null),
    enabled: pool !== null,
    staleTime: 60_000,
    retry: 1,
  });
