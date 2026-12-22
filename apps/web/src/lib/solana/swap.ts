/** Quotes and trades: the MEEMS curve, then its DAMM v2 pool, and Jupiter for everything else. */
import {
  buyFeeOnTop,
  buyFeeSplit,
  EXTERNAL_SWAP_FEE_BPS,
  splitBuyFee,
} from "@meems/protocol/launchpad";
import { splitCollectedFee } from "@meems/protocol/reward-math";
import {
  CpAmm,
  getCurrentPoint as getPoolPoint,
  getTokenProgram as getPoolTokenProgram,
  SwapMode as PoolSwapMode,
} from "@meteora-ag/cp-amm-sdk";
import {
  DAMM_V2_MIGRATION_FEE_ADDRESS,
  DynamicBondingCurveClient,
  deriveDammV2PoolAddress,
  getCurrentPoint,
  SwapMode,
} from "@meteora-ag/dynamic-bonding-curve-sdk";
import { TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import {
  type Connection,
  PublicKey,
  SystemProgram,
  type TransactionInstruction,
  VersionedTransaction,
} from "@solana/web3.js";
import BN from "bn.js";
import type { Coin } from "../launchpad/types.ts";
import type { WalletSession } from "../wallet.ts";
import { WSOL_MINT } from "./curve.ts";
import { fetchPublicConfig, getConnection, postJson } from "./rpc.ts";
import { type SentTx, type Speed, sendInstructions, signAndSend, simulate } from "./send.ts";

export type Side = "BUY" | "SELL";

export type JupiterQuote = {
  readonly inputMint: string;
  readonly outputMint: string;
  readonly inAmount: string;
  readonly outAmount: string;
  readonly otherAmountThreshold: string;
  readonly priceImpactPct: string;
  readonly platformFee?: { readonly amount?: string; readonly feeBps?: number } | null;
};

/** What `trade` needs to rebuild the swap. The screen does not read it. */
type RawQuote =
  | {
      readonly route: "CURVE" | "POOL";
      readonly pool: string;
      /** What goes into the swap, after the MEEMS fee on a buy. */
      readonly spend: bigint;
    }
  | { readonly route: "JUPITER"; readonly jupiter: JupiterQuote };

export type TradeQuote = {
  readonly side: Side;
  /** What leaves the wallet. Lower than requested when a buy fills the rest of the curve. */
  readonly amountIn: bigint;
  readonly amountOut: bigint;
  readonly minimumOut: bigint;
  readonly feeLamports: bigint;
  readonly priceImpactBps: number | null;
  readonly route: "CURVE" | "POOL" | "JUPITER";
  readonly raw: RawQuote;
  /** Set when they pay a MEEMS coin with something other than SOL: that swap runs first. */
  readonly funding?: JupiterQuote;
};

export type QuoteInput = {
  readonly coin: Coin;
  readonly side: Side;
  readonly amountIn: bigint;
  readonly slippageBps: number;
  /** What a buy is paid with, when it is not SOL. `amountIn` is then in that token. */
  readonly payMint?: string;
};

const toBN = (value: bigint) => new BN(value.toString());
const toBigInt = (value: BN) => BigInt(value.toString());

/**
 * How far the fill is from the price before the trade, without the fee. Both Meteora programs hold
 * sqrt(lamports per token base unit) as a Q64.64 integer.
 */
export function priceImpactBps(input: {
  readonly side: Side;
  readonly inputAfterFee: bigint;
  readonly outputBeforeFee: bigint;
  readonly sqrtPrice: bigint;
}): number | null {
  const price = input.sqrtPrice * input.sqrtPrice;
  if (price === 0n) {
    return null;
  }
  const atSpot =
    input.side === "BUY"
      ? (input.inputAfterFee << 128n) / price
      : (input.inputAfterFee * price) >> 128n;
  if (atSpot === 0n) {
    return null;
  }
  const lost = atSpot - input.outputBeforeFee;
  return lost <= 0n ? 0 : Number((lost * 10_000n) / atSpot);
}

export function mapJupiterQuote(side: Side, jupiter: JupiterQuote): TradeQuote {
  const amountIn = BigInt(jupiter.inAmount);
  const amountOut = BigInt(jupiter.outAmount);
  const minimumOut = BigInt(jupiter.otherAmountThreshold);
  const impact = Number(jupiter.priceImpactPct);
  const charged = (jupiter.platformFee?.feeBps ?? 0) > 0;
  // Jupiter reports a sell fee in SOL. On a buy it is in tokens, so show its SOL value instead.
  const feeLamports = !charged
    ? 0n
    : side === "SELL"
      ? BigInt(jupiter.platformFee?.amount ?? "0")
      : (amountIn * EXTERNAL_SWAP_FEE_BPS) / 10_000n;
  return {
    side,
    amountIn,
    amountOut,
    minimumOut,
    feeLamports,
    // Jupiter sends a fraction of one, for display only.
    priceImpactBps: Number.isFinite(impact) ? Math.round(Math.abs(impact) * 10_000) : null,
    route: "JUPITER",
    raw: { route: "JUPITER", jupiter },
  };
}

async function quoteJupiter(input: QuoteInput): Promise<TradeQuote> {
  const { side, coin, amountIn, slippageBps } = input;
  const jupiter = await jupiterQuote(
    side === "BUY" ? (input.payMint ?? WSOL_MINT) : coin.mint,
    side === "BUY" ? coin.mint : WSOL_MINT,
    amountIn,
    slippageBps,
  );
  return mapJupiterQuote(side, jupiter);
}

const jupiterQuote = (
  inputMint: string,
  outputMint: string,
  amount: bigint,
  slippageBps: number,
): Promise<JupiterQuote> =>
  postJson<JupiterQuote>("/api/swap/quote", {
    inputMint,
    outputMint,
    amount: amount.toString(),
    slippageBps: Math.max(1, slippageBps),
  });

/** Our own coins are bought with SOL, so another token becomes SOL first. Counts on the least. */
async function quoteFunded(
  connection: Connection,
  input: QuoteInput,
  payMint: string,
): Promise<TradeQuote> {
  const funding = await jupiterQuote(payMint, WSOL_MINT, input.amountIn, input.slippageBps);
  const amountIn = BigInt(funding.otherAmountThreshold);
  return { ...(await quoteMeems(connection, { ...input, amountIn })), funding };
}

/** Loads a MEEMS coin's curve and, once it has graduated, the address of its pool. */
export async function loadCurve(connection: Connection, coin: Pick<Coin, "mint" | "poolAddress">) {
  const client = new DynamicBondingCurveClient(connection, "confirmed");
  const pool = await client.state.getPool(new PublicKey(coin.poolAddress));
  if (!pool || pool.poolState.baseMint.toBase58() !== coin.mint) {
    throw new Error("This coin's curve was not found on Solana.");
  }
  const config = await client.state.getPoolConfig(pool.poolState.config);
  if (!config) {
    throw new Error("This coin's launch settings were not found on Solana.");
  }
  const dammConfig = DAMM_V2_MIGRATION_FEE_ADDRESS[config.migrationFeeOption];
  const graduatedPool =
    pool.poolState.isMigrated === 1 && dammConfig
      ? deriveDammV2PoolAddress(dammConfig, pool.poolState.baseMint, config.quoteMint)
      : null;
  return { client, pool, config, graduatedPool };
}

/** What is left to swap once a buyer has paid the MEEMS fee. Selling has no MEEMS fee. */
const afterBuyFee = (side: Side, amountIn: bigint): bigint =>
  side === "BUY" ? amountIn - splitBuyFee(amountIn).fee : amountIn;

async function quoteMeems(connection: Connection, input: QuoteInput): Promise<TradeQuote> {
  const { coin, side, amountIn, slippageBps } = input;
  const { client, pool, config, graduatedPool } = await loadCurve(connection, coin);
  if (graduatedPool) {
    return quotePool(connection, graduatedPool, input);
  }
  if (pool.poolState.quoteReserve.gte(config.migrationQuoteThreshold)) {
    throw new Error("This coin just graduated and is moving to its pool. Try again in a minute.");
  }
  const swapBaseForQuote = side === "SELL";
  const offered = afterBuyFee(side, amountIn);
  const quote = client.pool.swapQuote2({
    virtualPool: pool,
    config,
    swapBaseForQuote,
    currentPoint: await getCurrentPoint(connection, config.activationType),
    slippageBps,
    swapMode: SwapMode.PartialFill,
    amountIn: toBN(offered),
  });
  const spend = offered - toBigInt(quote.amountLeft);
  // A buy that fills the curve is cut short, and the fee follows what is really spent.
  const buyFee = side === "SELL" ? 0n : spend === offered ? amountIn - offered : buyFeeOnTop(spend);
  const amountOut = toBigInt(quote.outputAmount);
  const exchangeFee = toBigInt(quote.tradingFee.add(quote.protocolFee));
  return {
    side,
    amountIn: spend + buyFee,
    amountOut,
    minimumOut: toBigInt(quote.minimumAmountOut),
    feeLamports: buyFee + exchangeFee,
    priceImpactBps: priceImpactBps({
      side,
      inputAfterFee: toBigInt(quote.excludedFeeInputAmount),
      outputBeforeFee: side === "SELL" ? amountOut + exchangeFee : amountOut,
      sqrtPrice: toBigInt(pool.poolState.sqrtPrice),
    }),
    route: "CURVE",
    raw: { route: "CURVE", pool: coin.poolAddress, spend },
  };
}

async function quotePool(
  connection: Connection,
  address: PublicKey,
  { coin, side, amountIn, slippageBps }: QuoteInput,
): Promise<TradeQuote> {
  const spend = afterBuyFee(side, amountIn);
  const amm = new CpAmm(connection);
  const poolState = await amm.fetchPoolState(address);
  const quote = amm.getQuote2({
    inputTokenMint: new PublicKey(side === "BUY" ? WSOL_MINT : coin.mint),
    // Basis points here. The older getQuote in the same SDK takes percent.
    slippage: slippageBps,
    currentPoint: await getPoolPoint(connection, poolState.activationType),
    poolState,
    tokenADecimal: 6,
    tokenBDecimal: 9,
    hasReferral: false,
    swapMode: PoolSwapMode.ExactIn,
    amountIn: toBN(spend),
  });
  if (!quote.minimumAmountOut) {
    throw new Error("The pool did not return a minimum for this trade. Try again.");
  }
  const amountOut = toBigInt(quote.outputAmount);
  const exchangeFee = toBigInt(quote.claimingFee.add(quote.protocolFee).add(quote.compoundingFee));
  return {
    side,
    amountIn,
    amountOut,
    minimumOut: toBigInt(quote.minimumAmountOut),
    feeLamports: amountIn - spend + exchangeFee,
    priceImpactBps: priceImpactBps({
      side,
      inputAfterFee: toBigInt(quote.excludedFeeInputAmount),
      outputBeforeFee: side === "SELL" ? amountOut + exchangeFee : amountOut,
      sqrtPrice: toBigInt(poolState.sqrtPrice),
    }),
    route: "POOL",
    raw: { route: "POOL", pool: address.toBase58(), spend },
  };
}

/** Trading closes at zero. This is MEEMS policy (D17): Solana itself does not stop a trade. */
export function assertAlive(coin: Pick<Coin, "venue" | "alive" | "run">, now = Date.now()): void {
  const over = !coin.alive || (coin.run !== null && now >= coin.run.endsAt * 1_000);
  if (coin.venue === "MEEMS" && over) {
    throw new Error("Trading closed at zero. A restream is the only way back.");
  }
}

export async function quoteTrade(connection: Connection, input: QuoteInput): Promise<TradeQuote> {
  if (input.amountIn <= 0n) {
    throw new Error("Enter an amount first.");
  }
  if (!Number.isInteger(input.slippageBps) || input.slippageBps < 0 || input.slippageBps > 5_000) {
    throw new Error("Slippage must be between 0% and 50%.");
  }
  assertAlive(input.coin);
  if (input.coin.venue !== "MEEMS") {
    return quoteJupiter(input);
  }
  return input.side === "BUY" && input.payMint && input.payMint !== WSOL_MINT
    ? quoteFunded(connection, input, input.payMint)
    : quoteMeems(connection, input);
}

/** Solana refuses a transfer that leaves an account with less than this. */
const RENT_EXEMPT_LAMPORTS = 890_880n;

/**
 * The MEEMS fee on a buy, in the same transaction as the swap: the creator's share straight to the
 * creator, the rest to the vault. If the creator's wallet is empty and the share is too small to
 * open it, the vault takes it and the server adds it to the survival pot.
 */
async function buyFeeInstructions(
  connection: Connection,
  fee: bigint,
  creatorShareBps: number,
  creator: PublicKey,
  vault: PublicKey,
  payer: PublicKey,
): Promise<readonly TransactionInstruction[]> {
  const share = splitCollectedFee(fee, buyFeeSplit(creatorShareBps)).creatorPart;
  const held = BigInt(await connection.getBalance(creator, "confirmed"));
  const toCreator = held + share >= RENT_EXEMPT_LAMPORTS ? share : 0n;
  return [
    { to: creator, lamports: toCreator },
    { to: vault, lamports: fee - toCreator },
  ]
    .filter(({ lamports }) => lamports > 0n)
    .map(({ to, lamports }) =>
      SystemProgram.transfer({ fromPubkey: payer, toPubkey: to, lamports }),
    );
}

/** Instructions for a quoted trade on a MEEMS curve or pool. */
export async function swapInstructions(
  connection: Connection,
  coin: Pick<Coin, "mint" | "creator" | "creatorShareBps">,
  quote: TradeQuote,
  owner: PublicKey,
  treasuryVault: string | null,
): Promise<readonly TransactionInstruction[]> {
  if (quote.raw.route === "JUPITER") {
    throw new Error("Jupiter builds its own transaction.");
  }
  const swap = await exchangeInstructions(connection, coin, quote, owner);
  if (quote.side === "SELL") {
    return swap;
  }
  if (!treasuryVault) {
    throw new Error("Buying is not open yet.");
  }
  const fee = await buyFeeInstructions(
    connection,
    quote.amountIn - quote.raw.spend,
    coin.creatorShareBps,
    new PublicKey(coin.creator),
    new PublicKey(treasuryVault),
    owner,
  );
  return [...fee, ...swap];
}

async function exchangeInstructions(
  connection: Connection,
  coin: Pick<Coin, "mint">,
  quote: TradeQuote,
  owner: PublicKey,
): Promise<readonly TransactionInstruction[]> {
  const { raw, side } = quote;
  if (raw.route === "JUPITER") {
    throw new Error("Jupiter builds its own transaction.");
  }
  const pool = new PublicKey(raw.pool);
  const amountIn = toBN(raw.spend);
  const minimumAmountOut = toBN(quote.minimumOut);
  if (raw.route === "CURVE") {
    const client = new DynamicBondingCurveClient(connection, "confirmed");
    const params = {
      owner,
      pool,
      swapBaseForQuote: side === "SELL",
      referralTokenAccount: null,
      swapMode: SwapMode.PartialFill as const,
      amountIn,
      minimumAmountOut,
    };
    // Hooked coins (D21) are Token-2022: their swaps carry the hook's accounts.
    const mint = await connection.getAccountInfo(new PublicKey(coin.mint));
    const hooked = mint?.owner.equals(TOKEN_2022_PROGRAM_ID) ?? false;
    const { instructions } = hooked
      ? await client.pool.swap2WithTransferHook(params)
      : await client.pool.swap2(params);
    return instructions;
  }
  const amm = new CpAmm(connection);
  const state = await amm.fetchPoolState(pool);
  const sol = new PublicKey(WSOL_MINT);
  const base = new PublicKey(coin.mint);
  const { instructions } = await amm.swap2({
    payer: owner,
    pool,
    inputTokenMint: side === "BUY" ? sol : base,
    outputTokenMint: side === "BUY" ? base : sol,
    tokenAMint: state.tokenAMint,
    tokenBMint: state.tokenBMint,
    tokenAVault: state.tokenAVault,
    tokenBVault: state.tokenBVault,
    tokenAProgram: getPoolTokenProgram(state.tokenAFlag),
    tokenBProgram: getPoolTokenProgram(state.tokenBFlag),
    referralTokenAccount: null,
    poolState: state,
    swapMode: PoolSwapMode.ExactIn,
    amountIn,
    minimumAmountOut,
  });
  return instructions;
}

async function tradeJupiter(
  connection: Connection,
  jupiter: JupiterQuote,
  wallet: WalletSession,
  speed: Speed | undefined,
): Promise<SentTx> {
  const built = await postJson<{
    readonly swapTransaction?: string;
    readonly lastValidBlockHeight?: number;
  }>("/api/swap/build", { quoteResponse: jupiter, userPublicKey: wallet.address, speed });
  if (!built.swapTransaction) {
    throw new Error("The swap could not be built. Get a new quote.");
  }
  const transaction = VersionedTransaction.deserialize(
    Uint8Array.from(atob(built.swapTransaction), (char) => char.charCodeAt(0)),
  );
  await simulate(connection, transaction);
  const lastValidBlockHeight =
    built.lastValidBlockHeight ?? (await connection.getLatestBlockhash()).lastValidBlockHeight;
  return signAndSend(connection, {
    transaction,
    lastValidBlockHeight,
    wallet,
    cluster: "mainnet-beta",
  });
}

/** Turns another token into SOL for a first buy. Returns the least that arrives. */
export async function swapToSol(
  input: { readonly mint: string; readonly amount: bigint; readonly slippageBps: number },
  wallet: WalletSession,
): Promise<bigint> {
  const jupiter = await jupiterQuote(input.mint, WSOL_MINT, input.amount, input.slippageBps);
  await tradeJupiter(getConnection(), jupiter, wallet, undefined);
  return BigInt(jupiter.otherAmountThreshold);
}

/**
 * Swaps what they pay with into SOL, then prices the buy again, because time has passed. If the
 * coin now gives less than they agreed to, it stops and says where the money is.
 */
async function fund(
  connection: Connection,
  coin: Coin,
  quote: TradeQuote,
  funding: JupiterQuote,
  wallet: WalletSession,
  speed: Speed | undefined,
): Promise<TradeQuote> {
  await tradeJupiter(connection, funding, wallet, speed);
  const next = await quoteMeems(connection, {
    coin,
    side: "BUY",
    amountIn: BigInt(funding.otherAmountThreshold),
    slippageBps: 100,
  }).catch(() => null);
  if (!next || next.amountOut < quote.minimumOut) {
    throw new Error(
      "The price moved while your money was changing to SOL, so we stopped. It is in your wallet as SOL. Buy again with SOL if you still want it.",
    );
  }
  return { ...next, minimumOut: quote.minimumOut };
}

export async function quoteCurveTrade(input: QuoteInput): Promise<TradeQuote> {
  return quoteTrade(getConnection(), input);
}

export async function trade(
  {
    coin,
    quote: agreed,
    copiedFrom,
    speed,
  }: { coin: Coin; quote: TradeQuote; copiedFrom?: string; speed?: Speed },
  wallet: WalletSession,
): Promise<SentTx> {
  const { cluster, treasuryVault } = await fetchPublicConfig();
  if (cluster !== coin.cluster) {
    throw new Error(`This coin is on ${coin.cluster} and this site is running on ${cluster}.`);
  }
  assertAlive(coin);
  const connection = getConnection();
  const quote = agreed.funding
    ? await fund(connection, coin, agreed, agreed.funding, wallet, speed)
    : agreed;
  const sent =
    quote.raw.route === "JUPITER"
      ? await tradeJupiter(connection, quote.raw.jupiter, wallet, speed)
      : await sendInstructions(connection, {
          instructions: await swapInstructions(
            connection,
            coin,
            quote,
            new PublicKey(wallet.address),
            treasuryVault,
          ),
          wallet,
          cluster,
          ...(speed ? { speed } : {}),
        });
  // The trade is already final, so a failed report must not look like a failed trade.
  await postJson("/api/trades", {
    signature: sent.signature,
    ...(copiedFrom ? { copiedFrom } : {}),
  }).catch(() => undefined);
  return sent;
}
