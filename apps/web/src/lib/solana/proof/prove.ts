/**
 * Proves the launch flow with throwaway in-memory keys: `bun scripts/devnet/prove.ts [devnet|mainnet]`.
 * 1. Runs the whole life of a coin on a local chain that executes the programs deployed on the cluster.
 * 2. Simulates on the cluster itself what does not need earlier MEEMS accounts.
 * It never sends a transaction to a real network and never reads or writes a key file.
 */
import {
  COLLECTED_SPLIT,
  type CurveTier,
  splitBuyFee,
  splitCurveTrade,
  splitTrade,
  survivalFromBuyFee,
} from "@meems/protocol/launchpad";
import { CpAmm } from "@meteora-ag/cp-amm-sdk";
import { deriveDbcPoolAddress } from "@meteora-ag/dynamic-bonding-curve-sdk";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  type TransactionInstruction,
  VersionedTransaction,
} from "@solana/web3.js";
import { allocatePot } from "../../../../server/holds.ts";
import type { Cluster } from "../../launchpad/types.ts";
import { claimInstructions, poolFeeInstructions } from "../claim.ts";
import { requireVault, verifyCurveConfig, WSOL_MINT } from "../curve.ts";
import { createConfigInstructions, launchInstructions, pumpLaunchInstructions } from "../launch.ts";
import { restreamInstructions } from "../restream.ts";
import { buildTransaction, sendInstructions } from "../send.ts";
import { loadCurve, quoteTrade, type Side, swapInstructions } from "../swap.ts";
import {
  claimCurveFees,
  createTreasury,
  readTreasury,
  treasuryAddresses,
  vaultSpend,
} from "../treasury.ts";
import { LocalChain } from "./local-chain.ts";

const SOL = 1_000_000_000n;
const URI = `https://meems.fun/api/metadata/${"a".repeat(64)}`;
const cluster: Cluster = process.argv[2] === "mainnet" ? "mainnet-beta" : "devnet";
const rpcUrl = `https://api.${cluster}.solana.com`;

const say = (text: string) => process.stdout.write(`${text}\n`);
function must(label: string, ok: boolean, detail = ""): void {
  say(`${ok ? "ok  " : "FAIL"} ${label}${detail ? `: ${detail}` : ""}`);
  if (!ok) {
    throw new Error(label);
  }
}

function signerFor(key: Keypair) {
  return {
    address: key.publicKey.toBase58(),
    signTransaction: async (bytes: Uint8Array) => {
      const transaction = VersionedTransaction.deserialize(bytes);
      transaction.sign([key]);
      return transaction.serialize();
    },
  };
}

async function proveTier(chain: LocalChain, tier: CurveTier): Promise<void> {
  say(`\n${tier} on a local chain running the ${cluster} programs`);
  const { connection } = chain;
  const [operator, creator, buyer] = [Keypair.generate(), Keypair.generate(), Keypair.generate()];
  for (const { publicKey } of [operator, creator, buyer]) {
    chain.fund(publicKey, 500);
  }
  const send = async (
    label: string,
    who: Keypair,
    instructions: readonly TransactionInstruction[],
    cosigners: readonly Keypair[] = [],
  ) => {
    await sendInstructions(connection, {
      instructions,
      wallet: signerFor(who),
      cluster,
      cosigners,
    });
    say(`ok   ${label}`);
  };
  const balance = async (key: PublicKey) => BigInt(await connection.getBalance(key));

  const createKey = Keypair.generate();
  const members = [Keypair.generate(), Keypair.generate(), Keypair.generate()] as const;
  const { multisigPda, vault } = treasuryAddresses(createKey.publicKey);
  for (const { publicKey } of members) {
    chain.fund(publicKey, 1);
  }
  await send(
    "create the 2-of-3 treasury",
    operator,
    await createTreasury(connection, {
      createKey: createKey.publicKey,
      payer: operator.publicKey,
      members: members.map(({ publicKey }) => publicKey),
    }),
    [createKey],
  );
  const treasury = await readTreasury(connection, multisigPda);
  must(
    "the treasury needs 2 of 3, and nobody outside it can change that",
    treasury.threshold === 2 && treasury.canVote === 3 && !treasury.fixedAuthority,
  );
  /** Two members approve, then the vault spends. */
  const vaultSends = async (label: string, instructions: readonly TransactionInstruction[]) => {
    const spend = await vaultSpend(connection, {
      multisigPda,
      vault,
      first: members[0].publicKey,
      second: members[1].publicKey,
      instructions,
    });
    await send(`${label}: first member proposes`, members[0], spend.propose);
    const alone = await spend
      .execute()
      .then((execute) => buildTransaction(connection, members[1].publicKey, [execute]))
      .then(
        () => "went through",
        () => "refused",
      );
    must("one signature cannot spend", alone === "refused");
    await send(`${label}: second member approves`, members[1], [spend.approve]);
    await send(`${label}: executed`, members[1], [await spend.execute()]);
  };
  await requireVault(connection, vault.toBase58(), operator.publicKey.toBase58());
  const refused = await requireVault(
    connection,
    operator.publicKey.toBase58(),
    operator.publicKey.toBase58(),
  ).catch(() => "refused");
  must("the operator's own wallet is refused as treasury", refused === "refused");

  const config = Keypair.generate();
  await send(
    "create config",
    operator,
    await createConfigInstructions(connection, {
      tier,
      vault,
      config: config.publicKey,
      payer: operator.publicKey,
    }),
    [config],
  );
  const settings = { config: config.publicKey.toBase58(), treasuryVault: vault.toBase58() };
  for (const check of (await verifyCurveConfig(connection, { ...settings, tier })).checks) {
    must(`config: ${check.label}`, check.ok, check.found);
  }

  const mint = Keypair.generate();
  await send(
    "launch with a 1 SOL first buy",
    creator,
    await launchInstructions(
      connection,
      {
        name: "Throwaway meem",
        symbol: "MEEM",
        metadataUri: URI,
        tier,
        firstBuyLamports: SOL,
        expiresAt: Math.floor(Date.now() / 1000) + 3_600,
      },
      settings,
      mint.publicKey,
      creator.publicKey,
    ),
    [mint],
  );
  const mintAccount = await connection.getAccountInfo(mint.publicKey);
  const mintData = mintAccount?.data ?? Buffer.alloc(82);
  must("mint authority is revoked", mintData.readUInt32LE(0) === 0);
  must("freeze authority is absent", mintData.readUInt32LE(46) === 0);
  must("supply is one billion", mintData.readBigUInt64LE(36) === 10n ** 15n);

  const coin = {
    mint: mint.publicKey.toBase58(),
    poolAddress: deriveDbcPoolAddress(
      new PublicKey(WSOL_MINT),
      mint.publicKey,
      config.publicKey,
    ).toBase58(),
    creator: creator.publicKey.toBase58(),
    // One tier proves the standard split, the other a founder's.
    creatorShareBps: tier === "QUICK" ? 2_000 : 3_200,
  };
  let potFromBuys = 0n;
  const tokens = async () => {
    const { value } = await connection.getTokenAccountsByOwner(buyer.publicKey, {
      programId: new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
    });
    return value
      .filter(({ account }) => mint.publicKey.equals(new PublicKey(account.data.subarray(0, 32))))
      .reduce((sum, { account }) => sum + account.data.readBigUInt64LE(64), 0n);
  };
  const quote = (side: Side, amountIn: bigint) =>
    quoteTrade(connection, {
      coin: { ...TEMPLATE, ...coin },
      side,
      amountIn,
      slippageBps: 100,
    });
  const swap = async (side: Side, amountIn: bigint) => {
    const quoted = await quote(side, amountIn);
    const [tokensBefore, solBefore] = [await tokens(), await balance(buyer.publicKey)];
    const payees = async () => [await balance(creator.publicKey), await balance(vault)] as const;
    const [creatorBefore, vaultBefore] = await payees();
    await send(
      `${side} on the ${quoted.route} (fee ${quoted.feeLamports}, impact ${quoted.priceImpactBps} bps)`,
      buyer,
      await swapInstructions(connection, coin, quoted, buyer.publicKey, vault.toBase58()),
    );
    const [creatorAfter, vaultAfter] = await payees();
    const [toCreator, toVault] = [creatorAfter - creatorBefore, vaultAfter - vaultBefore];
    const rule = splitBuyFee(side === "BUY" ? quoted.amountIn : 0n, coin.creatorShareBps);
    const off = toCreator + toVault - rule.fee;
    must(
      side === "BUY" ? "the buy pays the MEEMS fee" : "the sale pays MEEMS nothing",
      side === "BUY"
        ? off >= -1n && off <= 1n && toCreator - rule.creatorPart <= 1n
        : toCreator === 0n && toVault === 0n,
      `creator ${toCreator}, vault ${toVault}`,
    );
    potFromBuys += survivalFromBuyFee(toCreator, toVault);
    const moved = (await tokens()) - tokensBefore;
    const got = side === "BUY" ? moved : (await balance(buyer.publicKey)) - solBefore;
    const spread = quoted.amountOut - got;
    // A sell also pays network fees out of the SOL it receives.
    must(
      `${side} pays what was quoted`,
      side === "BUY" ? spread === 0n : spread >= 0n && spread < 2_100_000n,
      `${got} of ${quoted.amountOut}`,
    );
    return quoted;
  };

  await swap("BUY", SOL / 2n);
  await swap("SELL", (await tokens()) / 2n);

  const before = (await loadCurve(connection, coin)).pool.poolState;
  const probe = await swap("BUY", SOL);
  const after = (await loadCurve(connection, coin)).pool.poolState;
  const rule = splitTrade("BUY", SOL);
  const onCurve = splitCurveTrade(SOL - splitBuyFee(SOL).fee);
  const creatorGot = BigInt(after.creatorQuoteFee.sub(before.creatorQuoteFee).toString());
  const vaultGot = BigInt(after.partnerQuoteFee.sub(before.partnerQuoteFee).toString());
  must(
    "a 1 SOL buy costs the published fee",
    probe.feeLamports === rule.fee,
    `${probe.feeLamports}`,
  );
  must("creator gets the published share", creatorGot === onCurve.creatorPart, `${creatorGot}`);
  must(
    "the vault gets everything else collected",
    vaultGot === onCurve.fee - onCurve.protocolPart - onCurve.creatorPart,
  );

  const newcomer = Keypair.generate().publicKey.toBase58();
  const small = await quote("BUY", SOL / 100n);
  const vaultEarlier = await balance(vault);
  await send(
    "a small buy works when the creator's wallet is empty",
    buyer,
    await swapInstructions(
      connection,
      { ...coin, creator: newcomer },
      small,
      buyer.publicKey,
      vault.toBase58(),
    ),
  );
  must(
    "the creator's share then goes to the vault, for the pot",
    (await balance(vault)) - vaultEarlier === splitBuyFee(SOL / 100n).fee,
  );

  const owed = BigInt(after.creatorQuoteFee.toString());
  const creatorBefore = await balance(creator.publicKey);
  await send(
    "creator claims curve fees",
    creator,
    await claimInstructions(connection, coin, creator.publicKey),
  );
  const paid = (await balance(creator.publicKey)) - creatorBefore;
  must("the claim pays what was owed", owed - paid >= 0n && owed - paid < 1_000_000n, `${paid}`);

  const curve = await claimCurveFees(connection, new PublicKey(coin.poolAddress), vault);
  const vaultStart = await balance(vault);
  await vaultSends("MEEMS collects its fees", curve.instructions);
  const collected = (await balance(vault)) - vaultStart;
  const short = curve.owed - collected;
  must(
    "the vault received what it was owed, less account rent",
    short >= 0n && short <= 2_100_000n,
    `${collected} of ${curve.owed}`,
  );

  // The survival pot: the docs' share of what was collected, split by balance-time.
  const pot =
    potFromBuys +
    (curve.owed * COLLECTED_SPLIT.survivalBps) / (10_000n - COLLECTED_SPLIT.creatorBps);
  const survivors = [Keypair.generate().publicKey, Keypair.generate().publicKey] as const;
  const { payouts, remainder } = allocatePot(pot, [700n, 300n]);
  must("pot shares add up", payouts.reduce((a, b) => a + b, remainder) === pot, `${pot} lamports`);
  await vaultSends(
    "survivors are paid",
    survivors.map((to, i) =>
      SystemProgram.transfer({
        fromPubkey: vault,
        toPubkey: to,
        lamports: payouts[i] ?? 0n,
      }),
    ),
  );
  for (const [i, to] of survivors.entries()) {
    must(`survivor ${i + 1} received their share`, (await balance(to)) === payouts[i]);
  }
  must(
    "what is left after the pot is the treasury's own money",
    (await balance(vault)) - vaultStart === collected - pot + remainder,
  );

  const filling = await quote("BUY", 200n * SOL);
  must("a buy larger than the curve is cut", filling.amountIn < 200n * SOL, `${filling.amountIn}`);
  await swap("BUY", 200n * SOL);
  const waiting = await quote("BUY", SOL).catch(String);
  must("trading pauses with a clear message", String(waiting).includes("just graduated"));

  const { client } = await loadCurve(connection, coin);
  const migration = await client.migration.migrateToDammV2({
    payer: operator.publicKey,
    pool: new PublicKey(coin.poolAddress),
  });
  await send("graduate to DAMM v2", operator, migration.transaction.instructions, [
    migration.firstPositionNftKeypair,
    migration.secondPositionNftKeypair,
  ]);
  const { graduatedPool } = await loadCurve(connection, coin);
  if (!graduatedPool) {
    throw new Error("No graduated pool");
  }
  const amm = new CpAmm(connection);
  const pool = await amm.fetchPoolState(graduatedPool);
  // Splitting between two positions rounds down, so up to one unit per position belongs to nobody.
  const loose = pool.liquidity.sub(pool.permanentLockLiquidity);
  must(
    "all pool liquidity is permanently locked",
    !pool.liquidity.isZero() && !loose.isNeg() && loose.lten(2),
    `${loose} of ${pool.liquidity} loose`,
  );
  for (const [name, owner] of [
    ["creator", creator.publicKey],
    ["vault", vault],
  ] as const) {
    const held = await amm.getUserPositionByPool(graduatedPool, owner);
    must(
      `${name} holds one position with nothing withdrawable`,
      held.length === 1 &&
        held.every(
          ({ positionState }) =>
            // One unit is the rounding left over from the split.
            positionState.unlockedLiquidity.lten(1) && positionState.vestedLiquidity.isZero(),
        ),
      held.map(({ positionState }) => `${positionState.unlockedLiquidity} units`).join(),
    );
  }

  const pooled = await swap("BUY", SOL);
  must("pool buys route to the pool", pooled.route === "POOL");
  must("the pool charges the same fee", pooled.feeLamports === rule.fee, `${pooled.feeLamports}`);
  await swap("SELL", (await tokens()) / 4n);
  await send(
    "creator claims curve and pool fees together",
    creator,
    await claimInstructions(connection, coin, creator.publicKey),
  );

  const poolStart = await balance(vault);
  await vaultSends(
    "MEEMS collects pool fees",
    await poolFeeInstructions(connection, graduatedPool, vault),
  );
  const poolFees = (await balance(vault)) - poolStart;
  must("pool fees reach the vault", poolFees > 0n, `${poolFees}`);

  const vaultBefore = await balance(vault);
  const earlier = await balance(creator.publicKey);
  await send(
    "restream run 2",
    buyer,
    restreamInstructions({
      mint: coin.mint,
      creator: creator.publicKey.toBase58(),
      run: 2,
      runTier: "DAILY",
      treasuryVault: vault.toBase58(),
      payer: buyer.publicKey,
    }),
  );
  must("restream pays the vault 0.1875 SOL", (await balance(vault)) - vaultBefore === 187_500_000n);
  must(
    "restream pays the creator 0.0625 SOL",
    (await balance(creator.publicKey)) - earlier === 62_500_000n,
  );
}

const TEMPLATE = {
  cluster,
  venue: "MEEMS",
  name: "Throwaway meem",
  symbol: "MEEM",
  meem: {
    kind: "IMAGE",
    mediaUrl: null,
    sourceUrl: null,
    authorName: null,
    authorHandle: null,
    text: null,
  },
  creator: "",
  creatorShareBps: 2_000,
  createdAt: 0,
  run: null,
  alive: true,
  king: null,
  tier: null,
  graduated: false,
  curveProgressBps: null,
  priceUsd: null,
  marketCapUsd: null,
  volume24hUsd: null,
  change24hPct: null,
  stats: null,
  agent: null,
} as const;

/** Simulation skips signatures, so a public address with SOL can stand in as payer. Nothing is sent. */
async function simulateLive(): Promise<void> {
  say(`\nSimulated on ${cluster} itself (nothing sent)`);
  const live = new Connection(rpcUrl, "confirmed");
  const dbc = new PublicKey("dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN");
  const recent = await live.getSignaturesForAddress(dbc, { limit: 20 }, "confirmed");
  let payer: PublicKey | null = null;
  for (const { signature } of recent) {
    const found = await live.getTransaction(signature, {
      maxSupportedTransactionVersion: 0,
      commitment: "confirmed",
    });
    const candidate = found?.transaction.message.staticAccountKeys[0];
    if (candidate && (await live.getBalance(candidate)) > 1_000_000_000) {
      payer = candidate;
      break;
    }
  }
  if (!payer) {
    say("skip no funded public payer found");
    return;
  }
  const attempt = async (
    label: string,
    instructions: Promise<readonly TransactionInstruction[]>,
  ) => {
    const outcome = await instructions
      .then((list) => buildTransaction(live, payer, list))
      .then(
        ({ transaction }) => `passes, ${transaction.serialize().length} bytes`,
        (error: unknown) => `FAILS: ${String(error)}`,
      );
    say(`${outcome.startsWith("passes") ? "ok  " : "FAIL"} ${label}: ${outcome}`);
  };
  const { vault } = treasuryAddresses(Keypair.generate().publicKey);
  for (const tier of ["QUICK", "STANDARD"] as const) {
    await attempt(
      `create ${tier} config`,
      createConfigInstructions(live, { tier, vault, config: Keypair.generate().publicKey, payer }),
    );
  }
  await attempt(
    "restream",
    Promise.resolve(
      restreamInstructions({
        mint: WSOL_MINT,
        creator: payer.toBase58(),
        run: 2,
        runTier: "FLASH",
        treasuryVault: vault.toBase58(),
        payer,
      }),
    ),
  );
  for (const firstBuyLamports of [0n, SOL / 10n]) {
    await attempt(
      `pump.fun launch, first buy ${firstBuyLamports} lamports`,
      pumpLaunchInstructions(
        live,
        {
          name: "Throwaway meem",
          symbol: "MEEM",
          metadataUri: URI,
          tier: "QUICK",
          expiresAt: Math.floor(Date.now() / 1000) + 3_600,
          firstBuyLamports,
        },
        Keypair.generate().publicKey,
        payer,
      ),
    );
  }
}

const chain = new LocalChain(rpcUrl);
await proveTier(chain, "QUICK");
await proveTier(chain, "STANDARD");
say(`\nRPC methods used: ${[...chain.methods].sort().join(", ")}`);
await simulateLive();
