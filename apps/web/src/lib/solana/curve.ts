/**
 * MEEMS launch terms on Meteora's Dynamic Bonding Curve (docs/10-launchpad.md section 1).
 *
 * One constant-product segment sells 79% of supply on the curve and sends 21% to the pool:
 *   start market cap = threshold * p / (1 - p)^2,  graduation market cap = threshold / p
 *   HIGH:     about 67.3 SOL at the start, 952.4 SOL at graduation
 *   STANDARD: about 28.6 SOL at the start, 404.8 SOL at graduation
 *   QUICK:    about 10.1 SOL at the start, 142.9 SOL at graduation
 * Every tier is 14.2 times the starting price when they graduate.
 */
import {
  COLLECTED_SPLIT,
  CURVE_FEE_BPS,
  type CurveTier,
  GRADUATION_LAMPORTS,
  LAMPORTS_PER_SOL,
} from "@meems/protocol/launchpad";
import {
  ActivationType,
  BaseFeeMode,
  buildCurve,
  CollectFeeMode,
  type ConfigParameters,
  DammV2BaseFeeMode,
  DammV2DynamicFeeMode,
  DynamicBondingCurveClient,
  MigratedCollectFeeMode,
  MigrationFeeOption,
  MigrationOption,
  type PoolConfig,
  TokenAuthorityOption,
  TokenDecimal,
  TokenType,
} from "@meteora-ag/dynamic-bonding-curve-sdk";
import { type Connection, PublicKey, SystemProgram } from "@solana/web3.js";

export const WSOL_MINT = "So11111111111111111111111111111111111111112";
const SQUADS_V4 = new PublicKey("SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf");
const SUPPLY_TO_POOL_PERCENT = 21;
const TOTAL_SUPPLY = 1_000_000_000;
const BASE_DECIMALS = 6;
/** DBC counts fees in parts per billion. */
const FEE_NUMERATOR = CURVE_FEE_BPS * 100_000n;
const FEE_BPS = Number(CURVE_FEE_BPS);
/** The creator gets the same share of curve fees and of the locked position after graduation. */
const CREATOR_PERCENT = Number(COLLECTED_SPLIT.creatorBps / 100n);
const MEEMS_PERCENT = 100 - CREATOR_PERCENT;

/** `hooked`: a Token-2022 coin whose transfers run the MEEMS expiry hook (D21). */
export function curveParameters(tier: CurveTier, hooked = false): ConfigParameters {
  return buildCurve({
    token: {
      tokenType: hooked ? TokenType.Token2022 : TokenType.SPLToken,
      tokenBaseDecimal: TokenDecimal.SIX,
      tokenQuoteDecimal: TokenDecimal.NINE,
      tokenAuthorityOption: TokenAuthorityOption.Immutable,
      totalTokenSupply: TOTAL_SUPPLY,
      leftover: 0,
    },
    fee: {
      baseFeeParams: {
        baseFeeMode: BaseFeeMode.FeeSchedulerLinear,
        feeSchedulerParam: {
          startingFeeBps: FEE_BPS,
          endingFeeBps: FEE_BPS,
          numberOfPeriod: 0,
          totalDuration: 0,
        },
      },
      dynamicFeeEnabled: false,
      collectFeeMode: CollectFeeMode.QuoteToken,
      creatorTradingFeePercentage: CREATOR_PERCENT,
      poolCreationFee: 0,
      enableFirstSwapWithMinFee: false,
    },
    migration: {
      migrationOption: MigrationOption.MET_DAMM_V2,
      migrationFeeOption: MigrationFeeOption.Customizable,
      migrationFee: { feePercentage: 0, creatorFeePercentage: 0 },
      migratedPoolFee: {
        collectFeeMode: MigratedCollectFeeMode.QuoteToken,
        dynamicFee: DammV2DynamicFeeMode.Disabled,
        poolFeeBps: FEE_BPS,
      },
    },
    liquidityDistribution: {
      partnerLiquidityPercentage: 0,
      partnerPermanentLockedLiquidityPercentage: MEEMS_PERCENT,
      creatorLiquidityPercentage: 0,
      creatorPermanentLockedLiquidityPercentage: CREATOR_PERCENT,
    },
    lockedVesting: {
      totalLockedVestingAmount: 0,
      numberOfVestingPeriod: 0,
      cliffUnlockAmount: 0,
      totalVestingDuration: 0,
      cliffDurationFromMigrationTime: 0,
    },
    activationType: ActivationType.Timestamp,
    percentageSupplyOnMigration: SUPPLY_TO_POOL_PERCENT,
    migrationQuoteThreshold: Number(GRADUATION_LAMPORTS[tier] / LAMPORTS_PER_SOL),
  });
}

export type ConfigCheck = {
  readonly label: string;
  readonly ok: boolean;
  readonly found: string;
};

/** Every term we promise, compared with what the chain holds. Pure, so it can be tested. */
export function checkCurveConfig(
  config: PoolConfig,
  expected: {
    readonly tier: CurveTier;
    readonly treasuryVault: string;
    /** The expiry hook a hooked config must name. Null for a plain SPL config. */
    readonly hookProgram?: string | null;
  },
  /** The hook program the chain's config names, or null when it is a plain config. */
  foundHook: string | null = null,
): readonly ConfigCheck[] {
  const hook = expected.hookProgram ?? null;
  const same = (label: string, found: string, wanted: string): ConfigCheck => ({
    label,
    ok: found === wanted,
    found,
  });
  const reference = curveParameters(expected.tier);
  const { baseFee, dynamicFee } = config.poolFees;
  const vesting = [config.partnerLiquidityVestingInfo, config.creatorLiquidityVestingInfo];
  const unlocked =
    config.partnerLiquidityPercentage +
    config.creatorLiquidityPercentage +
    vesting.reduce((sum, { vestingPercentage }) => sum + vestingPercentage, 0);
  const locked = config.lockedVestingConfig;
  const flatFee =
    baseFee.firstFactor === 0 && baseFee.secondFactor.isZero() && baseFee.thirdFactor.isZero();
  // Unused curve points are zeroed on chain.
  const points = config.curve.filter(({ liquidity }) => !liquidity.isZero());
  const shape = (
    start: { toString(): string },
    curve: readonly { sqrtPrice: { toString(): string }; liquidity: { toString(): string } }[],
  ) =>
    [start, ...curve.flatMap(({ sqrtPrice, liquidity }) => [sqrtPrice, liquidity])]
      .map(String)
      .join(",");
  const onChainShape = shape(config.sqrtStartPrice, points);
  const ourShape = shape(reference.sqrtStartPrice, reference.curve);
  return [
    same("Fees go to the treasury vault", config.feeClaimer.toBase58(), expected.treasuryVault),
    same(
      "Leftover tokens go to the treasury vault",
      config.leftoverReceiver.toBase58(),
      expected.treasuryVault,
    ),
    same("Withdrawable liquidity", `${unlocked}%`, "0%"),
    same(
      "Permanently locked liquidity",
      `creator ${config.creatorPermanentLockedLiquidityPercentage}%, MEEMS ${config.partnerPermanentLockedLiquidityPercentage}%`,
      `creator ${CREATOR_PERCENT}%, MEEMS ${MEEMS_PERCENT}%`,
    ),
    same("Priced in SOL", config.quoteMint.toBase58(), WSOL_MINT),
    same(
      "Graduation, lamports raised",
      config.migrationQuoteThreshold.toString(),
      GRADUATION_LAMPORTS[expected.tier].toString(),
    ),
    {
      label: "Starting price and curve shape",
      ok: onChainShape === ourShape,
      found: onChainShape === ourShape ? "as published" : "different",
    },
    {
      label: "Trading fee on the curve",
      ok:
        baseFee.cliffFeeNumerator.toString() === FEE_NUMERATOR.toString() &&
        flatFee &&
        dynamicFee.initialized === 0,
      found: `${baseFee.cliffFeeNumerator.toString()} / 1,000,000,000${flatFee ? "" : ", changes over time"}`,
    },
    same(
      "Creator share of collected fees",
      `${config.creatorTradingFeePercentage}%`,
      `${CREATOR_PERCENT}%`,
    ),
    same("Fees collected in SOL only", String(config.collectFeeMode), "0"),
    {
      label: `Graduates to DAMM v2 with a flat ${FEE_BPS / 100}% fee in SOL`,
      ok:
        config.migrationOption === MigrationOption.MET_DAMM_V2 &&
        config.migrationFeeOption === MigrationFeeOption.Customizable &&
        config.migratedPoolFeeBps === FEE_BPS &&
        config.migratedCollectFeeMode === MigratedCollectFeeMode.QuoteToken &&
        config.migratedDynamicFee === DammV2DynamicFeeMode.Disabled &&
        config.migratedPoolBaseFeeMode === DammV2BaseFeeMode.FeeTimeSchedulerLinear,
      found: `option ${config.migrationOption}, ${config.migratedPoolFeeBps} bps`,
    },
    same("Migration fee", `${config.migrationFeePercentage}%`, "0%"),
    same("Pool creation fee", config.poolCreationFee.toString(), "0"),
    same("Transfer hook", foundHook ?? "none", hook ?? "none"),
    {
      label: hook
        ? "Token-2022, 6 decimals, fixed metadata, no mint authority"
        : "SPL token, 6 decimals, fixed metadata, no mint authority",
      ok:
        config.tokenType === (hook ? TokenType.Token2022 : TokenType.SPLToken) &&
        config.tokenDecimal === BASE_DECIMALS &&
        config.tokenUpdateAuthority === TokenAuthorityOption.Immutable,
      found: `type ${config.tokenType}, ${config.tokenDecimal} decimals, authority ${config.tokenUpdateAuthority}`,
    },
    same(
      "Supply, base units",
      config.fixedTokenSupplyFlag === 1 ? config.preMigrationTokenSupply.toString() : "not fixed",
      (BigInt(TOTAL_SUPPLY) * 10n ** BigInt(BASE_DECIMALS)).toString(),
    ),
    {
      label: "No team allocation",
      ok: locked.amountPerPeriod.isZero() && locked.cliffUnlockAmount.isZero(),
      found: locked.amountPerPeriod.isZero() && locked.cliffUnlockAmount.isZero() ? "none" : "some",
    },
  ];
}

export type CurveConfigReport = {
  readonly ok: boolean;
  readonly checks: readonly ConfigCheck[];
};

/** Reads the config from the chain and compares it with the published terms. */
export async function verifyCurveConfig(
  connection: Connection,
  input: {
    readonly config: string;
    readonly tier: CurveTier;
    readonly treasuryVault: string;
    readonly hookProgram?: string | null;
  },
): Promise<CurveConfigReport & { readonly state: PoolConfig }> {
  const client = new DynamicBondingCurveClient(connection, "confirmed");
  const found = await client.state.getPoolConfigWithKind(new PublicKey(input.config));
  if (!found) {
    throw new Error("The launch settings account was not found on Solana.");
  }
  const state = found.poolConfig;
  const foundHook = found.transferHookConfig?.transferHookProgram.toBase58() ?? null;
  const checks = checkCurveConfig(state, input, foundHook);
  return { ok: checks.every(({ ok }) => ok), checks, state };
}

function parseAddress(address: string): PublicKey {
  try {
    return new PublicKey(address.trim());
  } catch {
    throw new Error("That is not a Solana address.");
  }
}

/** Fees sent to the wrong kind of address cannot be recovered, so this refuses early. */
export async function requireVault(
  connection: Connection,
  address: string,
  operator: string,
): Promise<PublicKey> {
  const vault = parseAddress(address);
  // D22: the treasury is one plain wallet. It must still be a deliberate choice, not whoever is connected.
  if (vault.toBase58() === operator) {
    throw new Error(
      "That is the wallet you are connected with. Enter the treasury wallet address from go-live.",
    );
  }
  const account = await connection.getAccountInfo(vault);
  if (account?.owner.equals(SQUADS_V4)) {
    throw new Error(
      "That is a Squads multisig account, not a wallet, and it cannot spend fees. Enter the treasury wallet.",
    );
  }
  if (account && !account.owner.equals(SystemProgram.programId)) {
    throw new Error(
      "That address belongs to a program or token account. Enter the treasury wallet.",
    );
  }
  return vault;
}
