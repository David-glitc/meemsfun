/**
 * Proves the expiry hook kills a meemcoin everywhere: `bun demo/hook-proof.ts <hook.so> <hook program id>`.
 * Runs Meteora's real curve and Token-2022 programs, copied from mainnet into a local chain. Sends
 * nothing to any real network.
 */
import { readFileSync } from "node:fs";
import {
  DynamicBondingCurveClient,
  deriveDbcPoolAddress,
  SwapMode,
  TokenType,
} from "@meteora-ag/dynamic-bonding-curve-sdk";
import { address } from "@solana/kit";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedWithTransferHookInstruction,
  getAssociatedTokenAddressSync,
  getMint,
  getTransferHook,
  TOKEN_2022_PROGRAM_ID,
} from "@solana/spl-token";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import BN from "bn.js";
import { curveParameters, verifyCurveConfig, WSOL_MINT } from "../src/lib/solana/curve.ts";
import {
  createConfigInstructions,
  hookAccounts,
  launchInstructions,
  setExpiryInstruction,
} from "../src/lib/solana/launch.ts";
import { LocalChain } from "../src/lib/solana/proof/local-chain.ts";
import { sendInstructions } from "../src/lib/solana/send.ts";

const [soPath, hookId] = process.argv.slice(2);
if (!soPath || !hookId) {
  throw new Error("usage: bun demo/hook-proof.ts <hook.so> <hook program id>");
}
const HOOK = new PublicKey(hookId);
const SOL = 1_000_000_000;
const say = (text: string) => process.stdout.write(`${text}\n`);

const chain = new LocalChain("https://api.mainnet-beta.solana.com");
const { connection } = chain;
chain.svm.addProgram(address(HOOK.toBase58()), readFileSync(soPath));
const [partner, creator, alice, bob] = [0, 1, 2, 3].map(() => Keypair.generate());
for (const key of [partner, creator, alice, bob]) {
  chain.fund(key.publicKey, 500);
}

const signer = (key: Keypair) => ({
  address: key.publicKey.toBase58(),
  signTransaction: async (bytes: Uint8Array) => {
    const tx = VersionedTransaction.deserialize(bytes);
    tx.sign([key]);
    return tx.serialize();
  },
});
async function send(
  who: Keypair,
  instructions: readonly TransactionInstruction[],
  cosigners: readonly Keypair[] = [],
): Promise<string> {
  return sendInstructions(connection, {
    instructions,
    wallet: signer(who),
    cluster: "mainnet-beta",
    cosigners,
  }).then(
    () => "went through",
    async () => `refused (${await why(who, instructions, cosigners)})`,
  );
}

/** The lines that say why Solana refused, from a simulation of the same transaction. */
async function why(
  who: Keypair,
  instructions: readonly TransactionInstruction[],
  cosigners: readonly Keypair[],
): Promise<string> {
  const { blockhash } = await connection.getLatestBlockhash();
  const message = new TransactionMessage({
    payerKey: who.publicKey,
    recentBlockhash: blockhash,
    instructions: [...instructions],
  }).compileToV0Message();
  const tx = new VersionedTransaction(message);
  tx.sign(
    [who, ...cosigners].filter((k) =>
      message.staticAccountKeys.some(
        (a) =>
          a.equals(k.publicKey) && message.isAccountSigner(message.staticAccountKeys.indexOf(a)),
      ),
    ),
  );
  const sim = await connection.simulateTransaction(tx, { sigVerify: false });
  const logs = sim.value.logs ?? [];
  const telling = logs.filter((l) =>
    /expired|Error|failed|custom program error|Not permit/i.test(l),
  );
  return (telling.slice(-2).join(" | ") || String(sim.value.err)).slice(0, 220);
}
function check(label: string, got: string, want: "went through" | "refused"): void {
  const ok = got.startsWith(want);
  say(`${ok ? "ok  " : "FAIL"} ${label}: ${got}`);
  if (!ok) process.exitCode = 1;
}
const now = () => Number(chain.svm.getClock().unixTimestamp);
function warp(seconds: number): void {
  const clock = chain.svm.getClock();
  clock.unixTimestamp += BigInt(seconds);
  clock.slot += BigInt(seconds * 2);
  chain.svm.setClock(clock);
}

const client = new DynamicBondingCurveClient(connection, "confirmed");

async function launch(label: string, runSeconds: number) {
  const config = Keypair.generate();
  const made = await client.partner.createConfigWithTransferHook({
    ...curveParameters("QUICK"),
    tokenType: TokenType.Token2022,
    config: config.publicKey,
    payer: partner.publicKey,
    feeClaimer: partner.publicKey,
    leftoverReceiver: partner.publicKey,
    quoteMint: new PublicKey(WSOL_MINT),
    transferHookProgram: HOOK,
  });
  check(
    `${label}: curve config naming our hook`,
    await send(partner, made.instructions, [config]),
    "went through",
  );

  const mint = Keypair.generate();
  const pool = deriveDbcPoolAddress(new PublicKey(WSOL_MINT), mint.publicKey, config.publicKey);
  const created = await client.creator.createPoolWithTransferHook({
    name: "Last Wick",
    symbol: "WICK",
    uri: "https://meems.fun/api/metadata/x",
    payer: creator.publicKey,
    poolCreator: creator.publicKey,
    config: config.publicKey,
    baseMint: mint.publicKey,
  });
  const [metas] = PublicKey.findProgramAddressSync(
    [Buffer.from("extra-account-metas"), mint.publicKey.toBuffer()],
    HOOK,
  );
  const [record] = PublicKey.findProgramAddressSync(
    [Buffer.from("expiry"), mint.publicKey.toBuffer()],
    HOOK,
  );
  const expiry = Buffer.alloc(9);
  expiry.writeUInt8(0xee, 0);
  expiry.writeBigInt64LE(BigInt(now() + runSeconds), 1);
  const setExpiry = new TransactionInstruction({
    programId: HOOK,
    keys: [
      { pubkey: creator.publicKey, isSigner: true, isWritable: true },
      { pubkey: mint.publicKey, isSigner: true, isWritable: false },
      { pubkey: metas, isSigner: false, isWritable: true },
      { pubkey: record, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: expiry,
  });
  check(
    `${label}: launch and set the end time in one transaction`,
    await send(creator, [...created.instructions, setExpiry], [mint]),
    "went through",
  );
  return { mint: mint.publicKey, pool, config: config.publicKey };
}

async function swap(
  who: Keypair,
  pool: PublicKey,
  sell: boolean,
  amount: bigint,
  fill = false,
): Promise<string> {
  const tx = await client.pool
    .swap2WithTransferHook({
      owner: who.publicKey,
      pool,
      swapBaseForQuote: sell,
      referralTokenAccount: null,
      swapMode: fill ? SwapMode.PartialFill : SwapMode.ExactIn,
      amountIn: new BN(amount.toString()),
      minimumAmountOut: new BN(0),
    })
    .catch((e: unknown) => e);
  return tx instanceof Error ? `refused (${tx.message.slice(0, 140)})` : send(who, tx.instructions);
}

async function tokens(owner: PublicKey, mint: PublicKey): Promise<bigint> {
  const ata = getAssociatedTokenAddressSync(mint, owner, false, TOKEN_2022_PROGRAM_ID);
  const found = await connection.getAccountInfo(ata);
  return found ? Buffer.from(found.data).readBigUInt64LE(64) : 0n;
}

async function walletSend(
  from: Keypair,
  to: PublicKey,
  mint: PublicKey,
  amount: bigint,
): Promise<string> {
  const source = getAssociatedTokenAddressSync(mint, from.publicKey, false, TOKEN_2022_PROGRAM_ID);
  const dest = getAssociatedTokenAddressSync(mint, to, false, TOKEN_2022_PROGRAM_ID);
  const open = createAssociatedTokenAccountIdempotentInstruction(
    from.publicKey,
    dest,
    to,
    mint,
    TOKEN_2022_PROGRAM_ID,
  );
  const move = await createTransferCheckedWithTransferHookInstruction(
    connection,
    source,
    mint,
    dest,
    from.publicKey,
    amount,
    6,
    [],
    "confirmed",
    TOKEN_2022_PROGRAM_ID,
  );
  return send(from, [open, move]);
}

say("\n1. A coin on its curve, with a 1 hour run");
const a = await launch("coin A", 3_600);
check("alice buys before zero", await swap(alice, a.pool, false, BigInt(SOL)), "went through");
const bag = await tokens(alice.publicKey, a.mint);
say(`     alice holds ${bag} base units`);
check(
  "alice sends some to bob, wallet to wallet",
  await walletSend(alice, bob.publicKey, a.mint, bag / 4n),
  "went through",
);
check("bob sells part before zero", await swap(bob, a.pool, true, bag / 8n), "went through");

say("\n   ...the clock passes zero");
warp(3_601);
check("alice sells after zero", await swap(alice, a.pool, true, bag / 4n), "refused");
check("bob buys after zero", await swap(bob, a.pool, false, BigInt(SOL)), "refused");
check(
  "alice sends to bob after zero, so no other venue can trade it",
  await walletSend(alice, bob.publicKey, a.mint, 1n),
  "refused",
);
say(`     alice still holds ${await tokens(alice.publicKey, a.mint)} base units, frozen`);

say("\n2. Graduation: a coin that fills its curve before zero");
const b = await launch("coin B", 3_600);
check(
  "a whale fills the curve",
  await swap(alice, b.pool, false, BigInt(200 * SOL), true),
  "went through",
);
const migration = await client.migration
  .migrateToDammV2({ payer: partner.publicKey, pool: b.pool })
  .catch((e: unknown) => e);
check(
  "graduating a hooked coin to the locked pool",
  migration instanceof Error
    ? `refused (${migration.message.slice(0, 140)})`
    : await send(partner, migration.transaction.instructions, [
        migration.firstPositionNftKeypair,
        migration.secondPositionNftKeypair,
      ]),
  "went through",
);
const mintAfter = await getMint(connection, b.mint, "confirmed", TOKEN_2022_PROGRAM_ID);
const hookAfter = getTransferHook(mintAfter);
say(
  `     after graduation the mint's hook is ${hookAfter?.programId.toBase58() ?? "gone"}, authority ${hookAfter?.authority.toBase58() ?? "none"}`,
);
const whaleBag = await tokens(alice.publicKey, b.mint);
check(
  "after graduation, a wallet send before zero",
  await walletSend(alice, bob.publicKey, b.mint, whaleBag / 10n),
  "went through",
);
warp(3_601);
// Graduation strips the hook, so a coin that graduated before zero keeps moving. Recorded in D21.
check(
  "after graduation and zero, a wallet send still moves (the hook is gone)",
  await walletSend(alice, bob.publicKey, b.mint, 1n),
  "went through",
);

say(
  "\n3. The MEEMS launch code: hooked 200 SOL settings, stop time and first buy in one transaction",
);
{
  const config = Keypair.generate();
  const made = await createConfigInstructions(connection, {
    tier: "HIGH",
    vault: partner.publicKey,
    config: config.publicKey,
    payer: partner.publicKey,
    hookProgram: HOOK,
  });
  check("hooked HIGH settings from our code", await send(partner, made, [config]), "went through");
  const report = await verifyCurveConfig(connection, {
    config: config.publicKey.toBase58(),
    tier: "HIGH",
    treasuryVault: partner.publicKey.toBase58(),
    hookProgram: HOOK.toBase58(),
  });
  const wrong = report.checks.filter(({ ok }) => !ok).map(({ label }) => label);
  check(
    "our settings check passes on the hooked config",
    wrong.length === 0 ? "went through" : `refused (${wrong.join(", ")})`,
    "went through",
  );
  const mint = Keypair.generate();
  const launchIxs = await launchInstructions(
    connection,
    {
      name: "Last Wick",
      symbol: "WICK",
      metadataUri: "https://meems.fun/api/metadata/x",
      tier: "HIGH",
      firstBuyLamports: BigInt(SOL),
      expiresAt: now() + 3_600,
    },
    {
      config: config.publicKey.toBase58(),
      treasuryVault: partner.publicKey.toBase58(),
      hookProgram: HOOK.toBase58(),
    },
    mint.publicKey,
    creator.publicKey,
  );
  check(
    "launch, stop time and 1 SOL first buy in one transaction",
    await send(creator, launchIxs, [mint]),
    "went through",
  );
  const bought = await tokens(creator.publicKey, mint.publicKey);
  check(
    "the creator holds the first buy",
    bought > 0n ? "went through" : "refused (no tokens)",
    "went through",
  );
  const pool = deriveDbcPoolAddress(new PublicKey(WSOL_MINT), mint.publicKey, config.publicKey);
  check("alice buys before zero", await swap(alice, pool, false, BigInt(SOL)), "went through");
  warp(3_601);
  check("the creator sells after zero", await swap(creator, pool, true, bought / 2n), "refused");
  check(
    "the creator sends after zero",
    await walletSend(creator, bob.publicKey, mint.publicKey, 1n),
    "refused",
  );
}

say("\n4. Griefing: someone pre-funds the hook's addresses for a coin before it launches");
{
  const config = Keypair.generate();
  const made = await createConfigInstructions(connection, {
    tier: "HIGH",
    vault: partner.publicKey,
    config: config.publicKey,
    payer: partner.publicKey,
    hookProgram: HOOK,
  });
  await send(partner, made, [config]);
  const mint = Keypair.generate();
  const { metas, record } = hookAccounts(HOOK, mint.publicKey);
  check(
    "a stranger sends lamports to both hook addresses first",
    await send(bob, [
      SystemProgram.transfer({ fromPubkey: bob.publicKey, toPubkey: metas, lamports: 900_000 }),
      SystemProgram.transfer({ fromPubkey: bob.publicKey, toPubkey: record, lamports: 900_000 }),
    ]),
    "went through",
  );
  const launchIxs = await launchInstructions(
    connection,
    {
      name: "Last Wick",
      symbol: "WICK",
      metadataUri: "https://meems.fun/api/metadata/x",
      tier: "HIGH",
      firstBuyLamports: BigInt(SOL),
      expiresAt: now() + 3_600,
    },
    {
      config: config.publicKey.toBase58(),
      treasuryVault: partner.publicKey.toBase58(),
      hookProgram: HOOK.toBase58(),
    },
    mint.publicKey,
    creator.publicKey,
  );
  check("the launch still goes through", await send(creator, launchIxs, [mint]), "went through");
  const expiryAgain = setExpiryInstruction(HOOK, mint.publicKey, bob.publicKey, now() + 999_999);
  check(
    "nobody can set the stop time a second time",
    await send(bob, [expiryAgain], [mint]),
    "refused",
  );
  warp(3_601);
  check(
    "it still stops at zero",
    await walletSend(creator, bob.publicKey, mint.publicKey, 1n),
    "refused",
  );
}

say("\n5. Front-running: a stranger tries to set a coin's stop time before its launch lands");
{
  const mint = Keypair.generate();
  const early = setExpiryInstruction(HOOK, mint.publicKey, bob.publicKey, now());
  const unsigned = new TransactionInstruction({
    programId: HOOK,
    keys: early.keys.map((key) => ({
      ...key,
      isSigner: key.pubkey.equals(bob.publicKey),
    })),
    data: early.data,
  });
  check("without the mint's key it is refused", await send(bob, [unsigned]), "refused");
}
