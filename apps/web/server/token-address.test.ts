import { expect, test } from "bun:test";
import { getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { Keypair } from "@solana/web3.js";
import { associatedTokenAddress } from "./keys.ts";

test("finds a holder's account under either token program", async () => {
  const [owner, mint] = [Keypair.generate().publicKey, Keypair.generate().publicKey];
  expect(await associatedTokenAddress(owner.toBase58(), mint.toBase58())).toBe(
    getAssociatedTokenAddressSync(mint, owner).toBase58(),
  );
  expect(
    await associatedTokenAddress(
      owner.toBase58(),
      mint.toBase58(),
      TOKEN_2022_PROGRAM_ID.toBase58(),
    ),
  ).toBe(getAssociatedTokenAddressSync(mint, owner, false, TOKEN_2022_PROGRAM_ID).toBase58());
});
