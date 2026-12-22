import bs58 from "bs58";
import { type AuthAction, authMessage, type SignedRequest } from "../launchpad/types.ts";
import type { WalletSession } from "../wallet.ts";
import { explainWalletError } from "./errors.ts";

/** Signs a write to our API. This is a message, not a transaction, and moves no money. */
export async function signRequest<T>(
  action: AuthAction,
  payload: T,
  wallet: Pick<WalletSession, "address" | "signMessage">,
): Promise<SignedRequest<T>> {
  const issuedAt = Date.now();
  const nonce = crypto.randomUUID();
  const message = authMessage(action, wallet.address, issuedAt, nonce, JSON.stringify(payload));
  const signature = await wallet
    .signMessage(new TextEncoder().encode(message))
    .catch((error: unknown) => {
      throw explainWalletError(error);
    });
  return { wallet: wallet.address, issuedAt, nonce, signature: bs58.encode(signature), payload };
}
