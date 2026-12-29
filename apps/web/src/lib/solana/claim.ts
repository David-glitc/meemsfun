/** Creator fees: what the curve still holds, plus the locked pool position after graduation. */

import { CpAmm, getTokenProgram, getUnClaimLpFee } from "@meteora-ag/cp-amm-sdk";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { type Connection, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import BN from "bn.js";
import type { Coin } from "../launchpad/types.ts";
import type { WalletSession } from "../wallet.ts";
import { fetchPublicConfig, getConnection } from "./rpc.ts";
import { type SentTx, sendInstructions } from "./send.ts";
import { loadCurve } from "./swap.ts";

/** Fees waiting in the locked positions `owner` holds in a graduated pool. */
export async function poolFeeInstructions(
  connection: Connection,
  graduatedPool: PublicKey,
  owner: PublicKey,
): Promise<readonly TransactionInstruction[]> {
  const instructions: TransactionInstruction[] = [];
  const amm = new CpAmm(connection);
  const state = await amm.fetchPoolState(graduatedPool);
  for (const held of await amm.getUserPositionByPool(graduatedPool, owner)) {
    const { feeTokenA, feeTokenB } = getUnClaimLpFee(state, held.positionState);
    if (feeTokenA.isZero() && feeTokenB.isZero()) {
      continue;
    }
    const claim = await amm.claimPositionFee({
      owner,
      position: held.position,
      pool: graduatedPool,
      positionNftAccount: held.positionNftAccount,
      tokenAMint: state.tokenAMint,
      tokenBMint: state.tokenBMint,
      tokenAVault: state.tokenAVault,
      tokenBVault: state.tokenBVault,
      tokenAProgram: getTokenProgram(state.tokenAFlag),
      tokenBProgram: getTokenProgram(state.tokenBFlag),
    });
    instructions.push(...claim.instructions);
  }
  return instructions;
}

export async function claimInstructions(
  connection: Connection,
  coin: Pick<Coin, "mint" | "poolAddress">,
  creator: PublicKey,
): Promise<readonly TransactionInstruction[]> {
  const { client, pool, graduatedPool } = await loadCurve(connection, coin);
  if (!pool.poolState.creator.equals(creator)) {
    throw new Error("Only the wallet that launched this coin can claim its fees.");
  }
  const instructions: TransactionInstruction[] = [];
  if (!pool.poolState.creatorQuoteFee.isZero()) {
    const params = {
      creator,
      payer: creator,
      pool: new PublicKey(coin.poolAddress),
      maxBaseAmount: new BN(0),
      maxQuoteAmount: pool.poolState.creatorQuoteFee,
    };
    // Hooked coins (D21) are Token-2022 and have their own claim call.
    const mint = await connection.getAccountInfo(pool.poolState.baseMint);
    const claim = mint?.owner.equals(TOKEN_2022_PROGRAM_ID)
      ? await client.creator.claimCreatorTradingFee2({ ...params, receiver: creator })
      : await client.creator.claimCreatorTradingFee(params);
    instructions.push(...claim.instructions);
  }
  if (graduatedPool) {
    instructions.push(...(await poolFeeInstructions(connection, graduatedPool, creator)));
  }
  if (instructions.length === 0) {
    throw new Error("There are no fees to claim yet.");
  }
  return instructions;
}

export async function claimCreatorFees(
  { coin }: { readonly coin: Coin },
  wallet: WalletSession,
): Promise<SentTx> {
  const connection = getConnection();
  const { cluster } = await fetchPublicConfig();
  return sendInstructions(connection, {
    instructions: await claimInstructions(connection, coin, new PublicKey(wallet.address)),
    wallet,
    cluster,
  });
}
