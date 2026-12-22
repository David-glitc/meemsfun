/** Small token reads that work on any RPC, without its parsed or indexed methods. */
import { type AccountInfo, PublicKey } from "@solana/web3.js";
import { getConnection } from "./rpc.ts";

const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const TOKEN_2022_PROGRAM = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const DECIMALS_OFFSET = 44;
const AMOUNT_OFFSET = 64;

const isToken = (account: AccountInfo<Uint8Array>) =>
  account.owner.equals(TOKEN_PROGRAM) || account.owner.equals(TOKEN_2022_PROGRAM);

/** Decimals differ between coins (BONK has 5), so amounts must never assume 6. */
export async function fetchTokenDecimals(mint: string): Promise<number> {
  const account = await getConnection().getAccountInfo(new PublicKey(mint));
  const decimals = account && isToken(account) ? account.data[DECIMALS_OFFSET] : undefined;
  if (decimals === undefined) {
    throw new Error("This coin was not found on Solana.");
  }
  return decimals;
}

/** Base units in the owner's main token account, 0n when there is none. */
export async function fetchTokenBalance(owner: string, mint: string): Promise<bigint> {
  const addresses = [TOKEN_PROGRAM, TOKEN_2022_PROGRAM].map(
    (program) =>
      PublicKey.findProgramAddressSync(
        [new PublicKey(owner).toBytes(), program.toBytes(), new PublicKey(mint).toBytes()],
        ATA_PROGRAM,
      )[0],
  );
  const accounts = await getConnection().getMultipleAccountsInfo(addresses);
  return accounts.reduce((total, account) => {
    if (!account || !isToken(account)) {
      return total;
    }
    const view = new DataView(account.data.buffer, account.data.byteOffset, account.data.length);
    return total + view.getBigUint64(AMOUNT_OFFSET, true);
  }, 0n);
}
