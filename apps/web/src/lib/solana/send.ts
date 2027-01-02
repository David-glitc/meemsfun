/** The one path every MEEMS transaction takes: simulate, price, sign, send, confirm. */
import {
  ComputeBudgetProgram,
  type Connection,
  type Keypair,
  PublicKey,
  SendTransactionError,
  type TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import bs58 from "bs58";
import type { Cluster } from "../launchpad/types.ts";
import type { WalletSession } from "../wallet.ts";
import {
  explainFailure,
  explainLandedFailure,
  explainWalletError,
  NotConfirmedError,
} from "./errors.ts";
import { RpcRefusedError, wait } from "./rpc.ts";

export type SentTx = { readonly signature: string };
export type SendStep = "BUILD" | "SIGN" | "SEND" | "CONFIRM";
type Signer = Pick<WalletSession, "address" | "signTransaction">;

const MAX_UNITS = 1_400_000;
const MAX_TRANSACTION_BYTES = 1_232;
const MIN_UNIT_PRICE = 10_000;
export type Speed = "NORMAL" | "FAST";
/** What each speed bids: a place among recent fees, and the most it can ever add, in lamports. */
const SPEEDS = {
  NORMAL: { percentile: 0.75, most: 1_000_000 },
  FAST: { percentile: 0.95, most: 5_000_000 },
} as const;

/** Adds headroom because state can move between the simulation and the block. */
export function unitLimit(unitsConsumed: number): number {
  return Math.min(MAX_UNITS, Math.ceil((unitsConsumed * 12) / 10) + 5_000);
}

/** Micro-lamports per unit, from recent fees, inside a floor and a hard cap. */
export function unitPrice(
  recentFees: readonly number[],
  units: number,
  speed: Speed = "NORMAL",
): number {
  const { percentile, most } = SPEEDS[speed];
  const sorted = [...recentFees].sort((a, b) => a - b);
  const busy = sorted[Math.floor(sorted.length * percentile)] ?? 0;
  const cap = Math.floor((most * 1_000_000) / units);
  return Math.min(cap, Math.max(MIN_UNIT_PRICE, busy));
}

async function recentFees(
  connection: Connection,
  instructions: readonly TransactionInstruction[],
): Promise<readonly number[]> {
  const writable = new Set(
    instructions.flatMap(({ keys }) =>
      keys.filter((key) => key.isWritable).map((key) => key.pubkey.toBase58()),
    ),
  );
  try {
    const fees = await connection.getRecentPrioritizationFees({
      lockedWritableAccounts: [...writable].slice(0, 64).map((key) => new PublicKey(key)),
    });
    return fees.map(({ prioritizationFee }) => prioritizationFee);
  } catch {
    // The floor price is enough when the RPC has no fee data.
    return [];
  }
}

/** The network ran the transaction and it failed, so it was not sent. */
class SimulationFailedError extends Error {}

export async function simulate(
  connection: Connection,
  transaction: VersionedTransaction,
): Promise<number> {
  const { value } = await connection.simulateTransaction(transaction, {
    sigVerify: false,
    replaceRecentBlockhash: true,
    commitment: "confirmed",
  });
  if (value.err) {
    throw new SimulationFailedError(explainFailure(value.err, value.logs ?? []));
  }
  return value.unitsConsumed ?? MAX_UNITS;
}

/** Simulates the instructions, then returns them compiled with a fitted budget and fee. */
export async function buildTransaction(
  connection: Connection,
  payer: PublicKey,
  instructions: readonly TransactionInstruction[],
  speed: Speed = "NORMAL",
): Promise<{ readonly transaction: VersionedTransaction; readonly lastValidBlockHeight: number }> {
  const work = instructions.filter(
    ({ programId }) => !programId.equals(ComputeBudgetProgram.programId),
  );
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  const compile = (units: number, microLamports: number) =>
    new VersionedTransaction(
      new TransactionMessage({
        payerKey: payer,
        recentBlockhash: blockhash,
        instructions: [
          ComputeBudgetProgram.setComputeUnitLimit({ units }),
          ComputeBudgetProgram.setComputeUnitPrice({ microLamports }),
          ...work,
        ],
      }).compileToV0Message(),
    );
  const probe = compile(MAX_UNITS, MIN_UNIT_PRICE);
  if (serializedSize(probe) > MAX_TRANSACTION_BYTES) {
    throw new Error("This is too large for one Solana transaction. Try a shorter name.");
  }
  const units = unitLimit(await simulate(connection, probe));
  const price = unitPrice(await recentFees(connection, work), units, speed);
  return { transaction: compile(units, price), lastValidBlockHeight };
}

function serializedSize(transaction: VersionedTransaction): number {
  try {
    return transaction.serialize().length;
  } catch {
    // web3.js throws a RangeError when the message does not fit its own buffer.
    return Number.POSITIVE_INFINITY;
  }
}

async function confirm(
  connection: Connection,
  signature: string,
  raw: Uint8Array,
  lastValidBlockHeight: number,
): Promise<void> {
  for (let round = 1; ; round += 1) {
    await wait(1_500);
    // Read the height first: if it has passed, the status read after it is the final word.
    const expired =
      round % 4 === 0 &&
      (await connection.getBlockHeight("confirmed").catch(() => 0)) > lastValidBlockHeight;
    const status = await connection
      .getSignatureStatuses([signature])
      .then(({ value }) => value[0])
      .catch(() => null);
    if (status?.err) {
      throw new Error(explainLandedFailure(status.err, signature));
    }
    if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") {
      return;
    }
    if (expired || round >= 80) {
      throw new NotConfirmedError(signature);
    }
    if (round % 3 === 0) {
      await connection
        .sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 })
        .catch(() => undefined);
    }
  }
}

/**
 * The node that checks a send can lag behind the one that gave the blockhash, and then refuses it
 * without running anything, often without saying why. So when no program ran, check the signed
 * transaction ourselves: a real fault is thrown with its reason, and a sound one is sent without
 * that node's check.
 */
async function broadcast(connection: Connection, signed: VersionedTransaction): Promise<void> {
  const raw = signed.serialize();
  try {
    await connection.sendRawTransaction(raw, { maxRetries: 0, preflightCommitment: "confirmed" });
  } catch (error) {
    if (!(error instanceof SendTransactionError) || (error.logs?.length ?? 0) > 0) {
      throw error;
    }
    await simulate(connection, signed);
    await connection.sendRawTransaction(raw, { maxRetries: 0, skipPreflight: true });
  }
}

/** Signs with the wallet first and any in-memory keys second, as wallets may add guard checks. */
export async function signAndSend(
  connection: Connection,
  input: {
    readonly transaction: VersionedTransaction;
    readonly lastValidBlockHeight: number;
    readonly wallet: Signer;
    readonly cluster: Cluster;
    readonly cosigners?: readonly Keypair[];
    readonly onStep?: (step: SendStep) => void;
  },
): Promise<SentTx> {
  const { transaction, lastValidBlockHeight, wallet, cluster, cosigners = [], onStep } = input;
  onStep?.("SIGN");
  const signed = VersionedTransaction.deserialize(
    await wallet.signTransaction(transaction.serialize(), cluster).catch((error: unknown) => {
      throw explainWalletError(error);
    }),
  );
  if (signed.message.staticAccountKeys[0]?.toBase58() !== wallet.address) {
    throw new Error("Your wallet switched accounts. Connect it again and retry.");
  }
  if (cosigners.length > 0) {
    signed.sign([...cosigners]);
  }
  const first = signed.signatures[0];
  if (!first?.some((byte) => byte !== 0)) {
    throw new Error("Your wallet returned an unsigned transaction. Nothing was sent.");
  }
  const signature = bs58.encode(first);
  const raw = signed.serialize();

  onStep?.("SEND");
  try {
    await broadcast(connection, signed);
  } catch (error) {
    if (error instanceof SendTransactionError) {
      throw new Error(explainFailure(error.message, error.logs ?? []));
    }
    if (error instanceof RpcRefusedError || error instanceof SimulationFailedError) {
      throw error;
    }
    // The connection dropped, so it may have been sent. Look for the signature before judging.
  }
  onStep?.("CONFIRM");
  await confirm(connection, signature, raw, lastValidBlockHeight);
  return { signature };
}

export async function sendInstructions(
  connection: Connection,
  input: {
    readonly instructions: readonly TransactionInstruction[];
    readonly speed?: Speed;
    readonly wallet: Signer;
    readonly cluster: Cluster;
    readonly cosigners?: readonly Keypair[];
    readonly onStep?: (step: SendStep) => void;
  },
): Promise<SentTx> {
  const { instructions, wallet, speed, ...rest } = input;
  rest.onStep?.("BUILD");
  const built = await buildTransaction(
    connection,
    new PublicKey(wallet.address),
    instructions,
    speed,
  );
  return signAndSend(connection, { ...built, ...rest, wallet });
}
