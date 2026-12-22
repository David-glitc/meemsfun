/** Pays to start another run for a dead meemcoin (docs/10-launchpad.md section 4). */
import {
  RUN_SECONDS,
  type RunTier,
  restreamMemo,
  restreamPrice,
  splitRestream,
} from "@meems/protocol/launchpad";
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import type { Coin } from "../launchpad/types.ts";
import type { WalletSession } from "../wallet.ts";
import { fetchPublicConfig, getConnection } from "./rpc.ts";
import { type SentTx, sendInstructions } from "./send.ts";

export const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

/** creator + vault = price. The server checks the same transfers before it starts the run. */
export function restreamInstructions(input: {
  readonly mint: string;
  readonly creator: string;
  readonly run: number;
  readonly runTier: RunTier;
  readonly treasuryVault: string;
  readonly payer: PublicKey;
}): readonly TransactionInstruction[] {
  const { creatorPart, vaultTransfer } = splitRestream(restreamPrice(input.run));
  const pay = (to: string, lamports: bigint) =>
    SystemProgram.transfer({ fromPubkey: input.payer, toPubkey: new PublicKey(to), lamports });
  return [
    pay(input.creator, creatorPart),
    pay(input.treasuryVault, vaultTransfer),
    new TransactionInstruction({
      programId: MEMO_PROGRAM,
      keys: [{ pubkey: input.payer, isSigner: true, isWritable: false }],
      data: Buffer.from(restreamMemo(input.mint, input.run, RUN_SECONDS[input.runTier]), "utf8"),
    }),
  ];
}

export async function restream(
  { coin, runTier }: { readonly coin: Coin; readonly runTier: RunTier },
  wallet: WalletSession,
): Promise<SentTx> {
  // The page can be minutes old, and paying for a run that has already started is lost money.
  const [{ cluster, treasuryVault }, response] = await Promise.all([
    fetchPublicConfig(),
    fetch(`/api/coins/${encodeURIComponent(coin.mint)}`, { cache: "no-store" }),
  ]);
  if (!response.ok) {
    throw new Error("Could not check this coin's current run. Nothing was sent.");
  }
  const { coin: current }: { readonly coin: Coin } = await response.json();
  if (!current.run || current.venue !== "MEEMS") {
    throw new Error("Only coins launched on MEEMS can be restreamed.");
  }
  if (current.alive || current.run.number !== coin.run?.number) {
    throw new Error("Somebody already restreamed this coin. Nothing was sent.");
  }
  if (!treasuryVault) {
    throw new Error("Restreams are not open yet.");
  }
  return sendInstructions(getConnection(), {
    instructions: restreamInstructions({
      mint: current.mint,
      creator: current.creator,
      run: current.run.number + 1,
      runTier,
      treasuryVault,
      payer: new PublicKey(wallet.address),
    }),
    wallet,
    cluster,
  });
}
