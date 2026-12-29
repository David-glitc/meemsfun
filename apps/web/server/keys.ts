/** base58, wallet signatures and program-derived addresses, without a Solana SDK in the Worker. */
import { type AuthAction, authMessage } from "../src/lib/launchpad/types.ts";
import { address, HttpError, type Json } from "./http.ts";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58Encode(bytes: Uint8Array): string {
  let value = 0n;
  for (const byte of bytes) {
    value = value * 256n + BigInt(byte);
  }
  let out = "";
  for (; value > 0n; value /= 58n) {
    out = ALPHABET.charAt(Number(value % 58n)) + out;
  }
  const zeros = bytes.findIndex((b) => b !== 0);
  return "1".repeat(zeros === -1 ? bytes.length : zeros) + out;
}

/** Returns null for anything that is not base58. */
export function base58Decode(input: string): Uint8Array<ArrayBuffer> | null {
  let value = 0n;
  for (const char of input) {
    const digit = ALPHABET.indexOf(char);
    if (digit < 0) {
      return null;
    }
    value = value * 58n + BigInt(digit);
  }
  const bytes: number[] = [];
  for (; value > 0n; value >>= 8n) {
    bytes.unshift(Number(value & 255n));
  }
  const zeros = /^1*/.exec(input)?.[0].length ?? 0;
  return new Uint8Array([...new Array<number>(zeros).fill(0), ...bytes]);
}

function keyBytes(value: string): Uint8Array<ArrayBuffer> {
  const bytes = base58Decode(value);
  if (bytes?.length !== 32) {
    throw new HttpError(400, "That is not a Solana address");
  }
  return bytes;
}

export const AUTH_WINDOW_SECONDS = 300;

export type Verified = { readonly wallet: string; readonly nonce: string };

/**
 * Checks an ed25519 wallet signature over `authMessage`. The caller must still spend the nonce.
 * `issuedAt` may be in seconds or milliseconds; the signed text holds it exactly as sent.
 */
export async function verifySigned(
  action: AuthAction,
  signed: Json,
  payload: unknown,
  nowSeconds: number,
): Promise<Verified> {
  const { issuedAt, nonce, signature } = signed;
  const wallet = address(signed["wallet"], "wallet");
  if (typeof issuedAt !== "number" || !Number.isSafeInteger(issuedAt)) {
    throw new HttpError(400, "issuedAt must be a whole number");
  }
  if (typeof nonce !== "string" || !/^[\w-]{8,64}$/.test(nonce)) {
    throw new HttpError(400, "nonce must be 8 to 64 letters, digits, - or _");
  }
  const issuedSeconds = issuedAt > 100_000_000_000 ? issuedAt / 1_000 : issuedAt;
  if (Math.abs(nowSeconds - issuedSeconds) > AUTH_WINDOW_SECONDS) {
    throw new HttpError(401, "That signature has expired. Sign again.");
  }
  const raw = typeof signature === "string" ? base58Decode(signature.slice(0, 100)) : null;
  if (raw?.length !== 64) {
    throw new HttpError(401, "The wallet signature is not valid");
  }
  const message = authMessage(action, wallet, issuedAt, nonce, JSON.stringify(payload));
  let valid = false;
  try {
    const key = await crypto.subtle.importKey("raw", keyBytes(wallet), "Ed25519", false, [
      "verify",
    ]);
    valid = await crypto.subtle.verify("Ed25519", key, raw, new TextEncoder().encode(message));
  } catch {
    valid = false;
  }
  if (!valid) {
    throw new HttpError(401, "The wallet signature is not valid");
  }
  return { wallet, nonce };
}

/** Constant-time comparison through fixed-length digests. */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const digests = await Promise.all(
    [a, b].map(
      async (s) => new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(s))),
    ),
  );
  let difference = 0;
  for (let i = 0; i < 32; i += 1) {
    difference |= (digests[0]?.[i] ?? 0) ^ (digests[1]?.[i] ?? 1);
  }
  return difference === 0;
}

const P = 2n ** 255n - 19n;

function power(base: bigint, exponent: bigint): bigint {
  let result = 1n;
  let b = ((base % P) + P) % P;
  for (let e = exponent; e > 0n; e >>= 1n) {
    if (e & 1n) {
      result = (result * b) % P;
    }
    b = (b * b) % P;
  }
  return result;
}

const D = (((-121665n * power(121666n, P - 2n)) % P) + P) % P;

/** True when the 32 bytes decode to an ed25519 point. Program-derived addresses never do. */
function isOnCurve(bytes: Uint8Array): boolean {
  let y = 0n;
  for (let i = 31; i >= 0; i -= 1) {
    y = (y << 8n) | BigInt(bytes[i] ?? 0);
  }
  const sign = y >> 255n;
  y &= (1n << 255n) - 1n;
  const y2 = (y * y) % P;
  const x2 = ((y2 - 1n + P) * power(D * y2 + 1n, P - 2n)) % P;
  if (x2 === 0n) {
    return sign === 0n;
  }
  return power(x2, (P - 1n) / 2n) === 1n;
}

export async function programAddress(
  seeds: readonly Uint8Array[],
  programId: string,
): Promise<string> {
  const tail = [...keyBytes(programId), ...new TextEncoder().encode("ProgramDerivedAddress")];
  const head = seeds.flatMap((seed) => [...seed]);
  for (let bump = 255; bump >= 0; bump -= 1) {
    const hash = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new Uint8Array([...head, bump, ...tail])),
    );
    if (!isOnCurve(hash)) {
      return base58Encode(hash);
    }
  }
  throw new Error("No program address for these seeds");
}

const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ASSOCIATED_TOKEN_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";

/** `tokenProgram` is the program that owns the mint: Token-2022 for a coin with the expiry hook. */
export function associatedTokenAddress(
  owner: string,
  mint: string,
  tokenProgram: string = TOKEN_PROGRAM,
): Promise<string> {
  return programAddress(
    [keyBytes(owner), keyBytes(tokenProgram), keyBytes(mint)],
    ASSOCIATED_TOKEN_PROGRAM,
  );
}

export const DAMM_V2_PROGRAM = "cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG";
export const WSOL = "So11111111111111111111111111111111111111112";

/** DBC's migration configs for DAMM v2 (Meteora SDK, DAMM_V2_MIGRATION_FEE_ADDRESS). */
const MIGRATION_CONFIGS = [
  "7F6dnUcRuyM2TwR8myT1dYypFXpPSxqwKNSFNkxyNESd",
  "2nHK1kju6XjphBLbNxpM5XRGFj7p9U8vvNzyZiha1z6k",
  "Hv8Lmzmnju6m7kcokVKvwqz7QPmdX9XfKjJsXz8RXcjp",
  "2c4cYd4reUYVRAB9kUUkrq55VPyy2FNQ3FDL4o12JXmq",
  "AkmQWebAwFvWk55wBoCr5D62C6VVDTzi84NJuD9H7cFD",
  "DbCRBj8McvPYHJG1ukj8RE15h2dCNUdTAESG49XpQ44u",
  "A8gMrEPJkacWkcb3DGwtJwTe16HktSEfvwtuDh2MCtck",
] as const;

/** Every DAMM v2 pool this mint could have graduated into. */
export function graduatedPoolCandidates(mint: string): Promise<string[]> {
  const [a, b] = [keyBytes(mint), keyBytes(WSOL)];
  const firstDifference = a.findIndex((byte, i) => byte !== b[i]);
  const mintIsLarger = (a[firstDifference] ?? 0) > (b[firstDifference] ?? 0);
  const ordered = mintIsLarger ? [a, b] : [b, a];
  return Promise.all(
    MIGRATION_CONFIGS.map((config) =>
      programAddress(
        [new TextEncoder().encode("pool"), keyBytes(config), ...ordered],
        DAMM_V2_PROGRAM,
      ),
    ),
  );
}
