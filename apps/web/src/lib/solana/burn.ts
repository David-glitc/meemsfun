/** D23: burn some of a meemcoin from your own wallet for a badge. Nothing is paid for it. */
import {
  createBurnCheckedInstruction,
  getAssociatedTokenAddressSync,
  getMint,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import type { WalletSession } from "../wallet.ts";
import { fetchPublicConfig, getConnection } from "./rpc.ts";
import { sendInstructions } from "./send.ts";

export async function burn(
  { mint, tokens }: { readonly mint: string; readonly tokens: bigint },
  wallet: WalletSession,
): Promise<string> {
  if (tokens <= 0n) {
    throw new Error("Pick how much to burn.");
  }
  const connection = getConnection();
  const mintKey = new PublicKey(mint);
  const owner = new PublicKey(wallet.address);
  const [{ cluster }, account] = await Promise.all([
    fetchPublicConfig(),
    connection.getAccountInfo(mintKey),
  ]);
  if (!account) {
    throw new Error("Solana did not find this coin. Nothing was burned.");
  }
  const program = account.owner.equals(TOKEN_2022_PROGRAM_ID)
    ? TOKEN_2022_PROGRAM_ID
    : TOKEN_PROGRAM_ID;
  const { decimals } = await getMint(connection, mintKey, "confirmed", program);
  const from = getAssociatedTokenAddressSync(mintKey, owner, false, program);
  const { signature } = await sendInstructions(connection, {
    instructions: [
      createBurnCheckedInstruction(from, mintKey, owner, tokens, decimals, [], program),
    ],
    wallet,
    cluster,
  });
  const reply = await fetch("/api/burns", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ signature }),
  });
  if (!reply.ok) {
    throw new Error("Burned on Solana, but the badge has not shown up yet. It will on retry.");
  }
  return signature;
}
