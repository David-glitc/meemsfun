/** Creates coins on the MEEMS curve or on pump.fun, and the curve settings both tiers use. */
import type { CurveTier } from "@meems/protocol/launchpad";
import {
  AccountsType,
  DynamicBondingCurveClient,
  getQuoteFromInputAmount,
  SwapMode,
} from "@meteora-ag/dynamic-bonding-curve-sdk";
import {
  type AccountMeta,
  type Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";
import BN from "bn.js";
import type { WalletSession } from "../wallet.ts";
import { curveParameters, requireVault, verifyCurveConfig, WSOL_MINT } from "./curve.ts";
import { fetchPublicConfig, getConnection } from "./rpc.ts";
import { type SendStep, type SentTx, sendInstructions } from "./send.ts";

export type LaunchStep = SendStep;
export type LaunchInput = {
  readonly name: string;
  readonly symbol: string;
  readonly metadataUri: string;
  readonly tier: CurveTier;
  readonly firstBuyLamports: bigint;
  /** Unix seconds the run ends. Written into the expiry hook on hooked launches. */
  readonly expiresAt: number;
};

const DBC_PROGRAM = new PublicKey("dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN");
/** The hook's own instruction tag, then the expiry as a little-endian i64. */
const SET_EXPIRY_TAG = 0xee;

/** The two accounts the hook keeps per coin: its extra-account list and its expiry record. */
export function hookAccounts(hook: PublicKey, mint: PublicKey) {
  const [metas] = PublicKey.findProgramAddressSync(
    [new TextEncoder().encode("extra-account-metas"), mint.toBytes()],
    hook,
  );
  const [record] = PublicKey.findProgramAddressSync(
    [new TextEncoder().encode("expiry"), mint.toBytes()],
    hook,
  );
  return { metas, record };
}

/** Writes the run's end into the hook, once, in the launch transaction (D21). */
export function setExpiryInstruction(
  hook: PublicKey,
  mint: PublicKey,
  payer: PublicKey,
  expiresAt: number,
): TransactionInstruction {
  const { metas, record } = hookAccounts(hook, mint);
  const data = new Uint8Array(9);
  data[0] = SET_EXPIRY_TAG;
  new DataView(data.buffer).setBigInt64(1, BigInt(expiresAt), true);
  return new TransactionInstruction({
    programId: hook,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: mint, isSigner: false, isWritable: false },
      { pubkey: metas, isSigner: false, isWritable: true },
      { pubkey: record, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.from(data),
  });
}

/**
 * What Token-2022 passes the hook on each transfer, in the order spl-token resolves it: the expiry
 * record, the hook program, then the extra-account list. Known before the accounts exist, so the
 * first buy can ride in the launch transaction.
 */
export function hookTransferAccounts(hook: PublicKey, mint: PublicKey): AccountMeta[] {
  const { metas, record } = hookAccounts(hook, mint);
  return [record, hook, metas].map((pubkey) => ({ pubkey, isSigner: false, isWritable: false }));
}

/** Token metadata limits on Solana. */
function checkLaunch({ name, symbol, metadataUri, firstBuyLamports }: LaunchInput): void {
  const bytes = (text: string) => new TextEncoder().encode(text).length;
  if (!name.trim() || bytes(name) > 32) {
    throw new Error("The name must be 1 to 32 characters. Emoji count as several.");
  }
  if (!symbol.trim() || bytes(symbol) > 10) {
    throw new Error("The ticker must be 1 to 10 characters. Emoji count as several.");
  }
  if (!metadataUri.startsWith("https://") || bytes(metadataUri) > 200) {
    throw new Error("The coin's metadata link is not valid. Upload the meem again.");
  }
  if (firstBuyLamports < 0n) {
    throw new Error("The first buy cannot be negative.");
  }
}

export async function createConfigInstructions(
  connection: Connection,
  input: {
    readonly tier: CurveTier;
    readonly vault: PublicKey;
    readonly config: PublicKey;
    readonly payer: PublicKey;
    /** Makes a Token-2022 config whose coins run this expiry hook. */
    readonly hookProgram?: PublicKey;
  },
): Promise<readonly TransactionInstruction[]> {
  const client = new DynamicBondingCurveClient(connection, "confirmed");
  const shared = {
    config: input.config,
    payer: input.payer,
    feeClaimer: input.vault,
    leftoverReceiver: input.vault,
    quoteMint: new PublicKey(WSOL_MINT),
  };
  const { instructions } = input.hookProgram
    ? await client.partner.createConfigWithTransferHook({
        ...curveParameters(input.tier, true),
        ...shared,
        transferHookProgram: input.hookProgram,
      })
    : await client.partner.createConfig2({ ...curveParameters(input.tier), ...shared });
  return instructions;
}

export async function launchInstructions(
  connection: Connection,
  input: LaunchInput,
  settings: {
    readonly config: string;
    readonly treasuryVault: string;
    readonly hookProgram?: string | null;
  },
  mint: PublicKey,
  creator: PublicKey,
): Promise<readonly TransactionInstruction[]> {
  checkLaunch(input);
  const report = await verifyCurveConfig(connection, { ...settings, tier: input.tier });
  const wrong = report.checks.find(({ ok }) => !ok);
  if (wrong) {
    throw new Error(`Launches are paused: the on-chain settings do not match (${wrong.label}).`);
  }
  const buyAmount = new BN(input.firstBuyLamports.toString());
  // The buy runs in the same transaction as the launch, so nobody can trade in between.
  const quote = buyAmount.isZero()
    ? null
    : getQuoteFromInputAmount({
        config: report.state,
        swapBaseForQuote: false,
        amountIn: buyAmount,
        swapMode: SwapMode.ExactIn,
        slippageBps: 100,
      });
  const client = new DynamicBondingCurveClient(connection, "confirmed");
  if (settings.hookProgram) {
    return hookedLaunch(client, input, settings.config, new PublicKey(settings.hookProgram), {
      mint,
      creator,
      buyAmount,
      minimumAmountOut: quote?.minimumAmountOut ?? null,
    });
  }
  const { instructions } = await client.creator.createPoolWithFirstBuy({
    createPoolParam: {
      baseMint: mint,
      config: new PublicKey(settings.config),
      name: input.name,
      symbol: input.symbol,
      uri: input.metadataUri,
      payer: creator,
      poolCreator: creator,
    },
    ...(quote?.minimumAmountOut
      ? {
          firstBuyParam: {
            buyer: creator,
            buyAmount,
            minimumAmountOut: quote.minimumAmountOut,
            referralTokenAccount: null,
          },
        }
      : {}),
  });
  return instructions;
}

/**
 * A hooked launch: the pool, then the hook's expiry, then the first buy, all in one transaction.
 * The expiry must exist before the first buy moves any of the coin, or the hook refuses it.
 */
async function hookedLaunch(
  client: DynamicBondingCurveClient,
  input: LaunchInput,
  config: string,
  hook: PublicKey,
  buy: {
    readonly mint: PublicKey;
    readonly creator: PublicKey;
    readonly buyAmount: BN;
    readonly minimumAmountOut: BN | null;
  },
): Promise<readonly TransactionInstruction[]> {
  const { mint, creator, buyAmount, minimumAmountOut } = buy;
  const createPoolParam = {
    baseMint: mint,
    config: new PublicKey(config),
    name: input.name,
    symbol: input.symbol,
    uri: input.metadataUri,
    payer: creator,
    poolCreator: creator,
    transferHookProgram: hook,
  };
  const { instructions } = await client.creator.createPoolWithFirstBuyWithTransferHook({
    createPoolParam,
    ...(minimumAmountOut
      ? {
          firstBuyParam: {
            buyer: creator,
            buyAmount,
            minimumAmountOut,
            referralTokenAccount: null,
            transferHookAccountsInfo: {
              slices: [{ accountsType: AccountsType.TransferHookBase, length: 3 }],
            },
            transferHookAccounts: hookTransferAccounts(hook, mint),
          },
        }
      : {}),
  });
  const created = instructions.findIndex((ix) => ix.programId.equals(DBC_PROGRAM));
  if (created < 0) {
    throw new Error("The launch could not be built. Nothing was sent.");
  }
  const expiry = setExpiryInstruction(hook, mint, creator, input.expiresAt);
  return [...instructions.slice(0, created + 1), expiry, ...instructions.slice(created + 1)];
}

export async function launchMeemsCoin(
  input: LaunchInput,
  wallet: WalletSession,
  onStep: (step: LaunchStep) => void,
): Promise<{ readonly mint: string } & SentTx> {
  onStep("BUILD");
  const { cluster, dbcConfigs, launchesOpen, treasuryVault, hook } = await fetchPublicConfig();
  // With the expiry hook live, every launch uses the hooked config (D21).
  const config = hook ? hook.config : dbcConfigs[input.tier];
  if (!launchesOpen || !config || !treasuryVault) {
    throw new Error("Launches are not open yet.");
  }
  const connection = getConnection();
  // Made in memory, used once to co-sign, then dropped. It controls nothing after the launch.
  const mint = Keypair.generate();
  // Audit fix (2026-12-22): the stop time follows Solana's clock, not this device's. The server
  // refuses a hooked coin whose stop time is more than 5 minutes off its run's end, and by then
  // the coin would already exist.
  const chainNow = hook
    ? await connection.getBlockTime(await connection.getSlot("confirmed"))
    : null;
  const drift = chainNow === null ? 0 : chainNow - Math.floor(Date.now() / 1000);
  const instructions = await launchInstructions(
    connection,
    { ...input, expiresAt: input.expiresAt + drift },
    { config, treasuryVault, hookProgram: hook?.program ?? null },
    mint.publicKey,
    new PublicKey(wallet.address),
  );
  const sent = await sendInstructions(connection, {
    instructions,
    wallet,
    cluster,
    cosigners: [mint],
    onStep,
  });
  return { mint: mint.publicKey.toBase58(), ...sent };
}

export async function pumpLaunchInstructions(
  connection: Connection,
  input: LaunchInput,
  mint: PublicKey,
  creator: PublicKey,
): Promise<readonly TransactionInstruction[]> {
  checkLaunch(input);
  // The pump SDK is about a megabyte, so only a pump.fun launch downloads it.
  const { getBuyTokenAmountFromSolAmount, OnlinePumpSdk, PUMP_SDK } = await import(
    "@pump-fun/pump-sdk"
  );
  const coin = {
    mint,
    name: input.name,
    symbol: input.symbol,
    uri: input.metadataUri,
    creator,
    user: creator,
    mayhemMode: false,
  };
  if (input.firstBuyLamports === 0n) {
    return [await PUMP_SDK.createV2Instruction(coin)];
  }
  const online = new OnlinePumpSdk(connection);
  const [global, feeConfig] = await Promise.all([online.fetchGlobal(), online.fetchFeeConfig()]);
  const quoteAmount = new BN(input.firstBuyLamports.toString());
  const amount = getBuyTokenAmountFromSolAmount({
    global,
    feeConfig,
    mintSupply: null,
    bondingCurve: null,
    amount: quoteAmount,
    quoteMint: new PublicKey(WSOL_MINT),
  });
  return PUMP_SDK.createV2AndBuyV2Instructions({ ...coin, global, amount, quoteAmount });
}

export async function launchPumpCoin(
  input: LaunchInput,
  wallet: WalletSession,
  onStep: (step: LaunchStep) => void,
): Promise<{ readonly mint: string } & SentTx> {
  onStep("BUILD");
  const { cluster } = await fetchPublicConfig();
  const connection = getConnection();
  const mint = Keypair.generate();
  const instructions = await pumpLaunchInstructions(
    connection,
    input,
    mint.publicKey,
    new PublicKey(wallet.address),
  );
  const sent = await sendInstructions(connection, {
    instructions,
    wallet,
    cluster,
    cosigners: [mint],
    onStep,
  });
  return { mint: mint.publicKey.toBase58(), ...sent };
}

/** One-time operator action from /ops. Pays rent only; the vault never signs here. */
export async function createCurveConfig(
  { tier, treasuryVault }: { readonly tier: CurveTier; readonly treasuryVault: string },
  wallet: WalletSession,
): Promise<{ readonly config: string } & SentTx> {
  const connection = getConnection();
  const { cluster } = await fetchPublicConfig();
  const vault = await requireVault(connection, treasuryVault, wallet.address);
  const config = Keypair.generate();
  const instructions = await createConfigInstructions(connection, {
    tier,
    vault,
    config: config.publicKey,
    payer: new PublicKey(wallet.address),
  });
  const sent = await sendInstructions(connection, {
    instructions,
    wallet,
    cluster,
    cosigners: [config],
  });
  return { config: config.publicKey.toBase58(), ...sent };
}
