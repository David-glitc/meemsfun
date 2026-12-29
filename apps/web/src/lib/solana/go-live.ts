/**
 * The operator's tool: `bun scripts/go-live.ts <command>`.
 *   keys     make the treasury key once, on this machine, outside the repository
 *   check    show addresses, balances and cost, and simulate. Sends nothing
 *   rehearse run all of `send` on a local copy of mainnet. Sends nothing
 *   send     create the treasury and launch settings on mainnet, verify, then switch launches on
 *   collect  bring earned fees into the treasury
 *   payout   pay survivors what finished runs owe them
 *   report   service health, usage for two weeks, and what is owed
 *   hook     after the expiry hook is deployed (HOOK_PROGRAM=<id>): create the hooked 200 SOL
 *            launch settings, verify them, and switch every launch to them (D21)
 * Keys are read from disk only to sign. They are never printed, logged or sent anywhere.
 *
 * Treasury custody (D22, decided 2026-12-18): one plain Solana key on the operator's machine
 * is the treasury. It receives MEEMS fees, holds survival pots, pays survivors and pays rent.
 * Whoever holds `treasury.json` controls all of it. Back it up offline.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createAssociatedTokenAccountIdempotentInstruction } from "@solana/spl-token";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  type TransactionInstruction,
  VersionedTransaction,
} from "@solana/web3.js";
import { associatedTokenAddress } from "../../../server/keys.ts";
import { poolFeeInstructions } from "./claim.ts";
import { verifyCurveConfig, WSOL_MINT } from "./curve.ts";
import { createConfigInstructions } from "./launch.ts";
import { buildTransaction, sendInstructions } from "./send.ts";
import { loadCurve } from "./swap.ts";
import { claimCurveFees, VAULT_SEED_LAMPORTS } from "./treasury.ts";

const FOLDER = join(homedir(), ".config/meems/treasury");
const SITE = process.env["MEEMS_SITE"] ?? "https://meems.fun";
const WRANGLER = join(import.meta.dir, "../../../wrangler.jsonc");
/** `treasury` signs everything. The config keys only name the settings accounts once, at creation. */
const NAMES = [
  "treasury",
  "config-quick",
  "config-standard",
  "config-high",
  "config-hook",
] as const;
type KeyName = (typeof NAMES)[number];
/** Covers the three settings accounts and the fee account, with room to spare. */
const OPERATOR_NEEDS = 0.02 * LAMPORTS_PER_SOL;

const say = (text: string) => process.stdout.write(`${text}\n`);
const sol = (lamports: number | bigint) => (Number(lamports) / LAMPORTS_PER_SOL).toFixed(4);
const pathOf = (name: KeyName) => join(FOLDER, `${name}.json`);

function makeKeys(): void {
  mkdirSync(FOLDER, { recursive: true, mode: 0o700 });
  chmodSync(FOLDER, 0o700);
  for (const name of NAMES) {
    if (existsSync(pathOf(name))) {
      continue;
    }
    // "wx" refuses to replace a key that already exists.
    writeFileSync(pathOf(name), JSON.stringify([...Keypair.generate().secretKey]), {
      mode: 0o600,
      flag: "wx",
    });
  }
}

function key(name: KeyName): Keypair {
  if (!existsSync(pathOf(name))) {
    throw new Error("No treasury key yet. Run: bun scripts/go-live.ts keys");
  }
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(pathOf(name), "utf8"))));
}

const RPC = process.env["SOLANA_RPC_URL"] ?? "https://api.mainnet-beta.solana.com";
let connection = new Connection(RPC, "confirmed");
let rehearsing = false;

const treasury = () => key("treasury");

function addresses() {
  return {
    vault: treasury().publicKey,
    quick: key("config-quick").publicKey,
    standard: key("config-standard").publicKey,
    high: key("config-high").publicKey,
  };
}

async function showAddresses(): Promise<number> {
  const at = addresses();
  const balance = await connection.getBalance(at.vault);
  say(`Treasury wallet  ${at.vault.toBase58()}`);
  say(`Quick settings   ${at.quick.toBase58()}`);
  say(`Standard         ${at.standard.toBase58()}`);
  say(`High (200 SOL)   ${at.high.toBase58()}`);
  say(`Treasury holds   ${sol(balance)} SOL, setup needs ${sol(OPERATOR_NEEDS)}`);
  return balance;
}

async function send(
  label: string,
  who: Keypair,
  instructions: readonly TransactionInstruction[],
  cosigners: readonly Keypair[] = [],
): Promise<string> {
  const { signature } = await sendInstructions(connection, {
    instructions,
    cluster: "mainnet-beta",
    cosigners,
    wallet: {
      address: who.publicKey.toBase58(),
      signTransaction: async (bytes: Uint8Array) => {
        const transaction = VersionedTransaction.deserialize(bytes);
        transaction.sign([who]);
        return transaction.serialize();
      },
    },
  });
  say(`done  ${label}${rehearsing ? " (rehearsal)" : `: https://solscan.io/tx/${signature}`}`);
  return signature;
}

const exists = async (address: PublicKey) => (await connection.getAccountInfo(address)) !== null;

async function check(): Promise<void> {
  const balance = await showAddresses();
  if (balance < OPERATOR_NEEDS) {
    say("\nSend that much SOL to the treasury wallet, then run check again.");
    return;
  }
  const { vault, quick } = addresses();
  const instructions = await createConfigInstructions(connection, {
    tier: "QUICK",
    vault,
    config: quick,
    payer: vault,
  });
  const { transaction } = await buildTransaction(connection, vault, instructions);
  say(`QUICK settings creation builds cleanly (${transaction.serialize().length} bytes).`);
}

function setVars(values: Readonly<Record<string, string>>): void {
  let file = readFileSync(WRANGLER, "utf8");
  for (const [name, value] of Object.entries(values)) {
    const line = new RegExp(`("${name}": )"[^"]*"`);
    if (!line.test(file)) {
      throw new Error(`${name} is missing from wrangler.jsonc`);
    }
    file = file.replace(line, `$1"${value}"`);
  }
  writeFileSync(WRANGLER, file);
}

/** Safe to repeat: every step is skipped when the chain already has it. */
async function goLive(): Promise<void> {
  await showAddresses();
  const operator = treasury();
  const { vault, quick, standard, high } = addresses();
  for (const [tier, config] of [
    ["QUICK", key("config-quick")],
    ["STANDARD", key("config-standard")],
    ["HIGH", key("config-high")],
  ] as const) {
    if (!(await exists(config.publicKey))) {
      const instructions = await createConfigInstructions(connection, {
        tier,
        vault,
        config: config.publicKey,
        payer: operator.publicKey,
      });
      await send(`${tier} settings created`, operator, instructions, [config]);
    }
    const report = await verifyCurveConfig(connection, {
      config: config.publicKey.toBase58(),
      tier,
      treasuryVault: vault.toBase58(),
    });
    for (const { label, ok, found } of report.checks) {
      say(`${ok ? "ok  " : "BAD "} ${tier}: ${label}: ${found}`);
    }
    if (!report.ok) {
      throw new Error(`${tier} settings do not match what we publish. Launches stay off.`);
    }
  }
  const feeAccount = new PublicKey(await associatedTokenAddress(vault.toBase58(), WSOL_MINT));
  if (!(await exists(feeAccount))) {
    await send("swap fee account opened", operator, [
      createAssociatedTokenAccountIdempotentInstruction(
        operator.publicKey,
        feeAccount,
        vault,
        new PublicKey(WSOL_MINT),
      ),
    ]);
  }
  if (rehearsing) {
    say("\nRehearsal passed. Nothing was sent and no setting was changed.");
    return;
  }
  setVars({
    MEEMS_TREASURY_VAULT: vault.toBase58(),
    MEEMS_DBC_QUICK: quick.toBase58(),
    MEEMS_DBC_STANDARD: standard.toBase58(),
    MEEMS_DBC_HIGH: high.toBase58(),
    SWAP_FEE_ACCOUNT: feeAccount.toBase58(),
    LAUNCHES_OPEN: "true",
  });
  say("\nEverything checks out. wrangler.jsonc is updated; deploy the site to open launches.");
}

async function rehearse(): Promise<void> {
  const { LocalChain } = await import("./proof/local-chain.ts");
  const chain = new LocalChain(RPC);
  chain.fund(treasury().publicKey, OPERATOR_NEEDS / LAMPORTS_PER_SOL);
  connection = chain.connection;
  rehearsing = true;
  await goLive();
  const left = await connection.getBalance(treasury().publicKey);
  say(`It cost ${sol(OPERATOR_NEEDS - left)} SOL.`);
  // Running it again must change nothing.
  await goLive();
  if ((await connection.getBalance(treasury().publicKey)) !== left) {
    throw new Error("A second run spent SOL again");
  }
}

/** The treasury key signs and pays for its own spending. */
function spend(label: string, instructions: readonly TransactionInstruction[]) {
  return send(label, treasury(), instructions);
}

const ADMIN_TOKEN = join(homedir(), ".config/meems/admin-token");
const readIfThere = (path: string) =>
  existsSync(path) ? readFileSync(path, "utf8").trim() : undefined;

async function api(path: string, body?: unknown): Promise<Record<string, unknown>> {
  const token = process.env["MEEMS_ADMIN_TOKEN"] ?? readIfThere(ADMIN_TOKEN);
  const reply = await fetch(`${SITE}/api/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!reply.ok) {
    throw new Error(`${path} answered ${reply.status}`);
  }
  return reply.json();
}

async function collect(): Promise<void> {
  const { vault } = addresses();
  const listed = new Map<string, string>();
  for (const feed of ["NEW", "DEAD", "GRADUATED"]) {
    const { coins } = await api(`coins?venue=MEEMS&feed=${feed}`);
    for (const coin of Array.isArray(coins) ? coins : []) {
      listed.set(String(coin.mint), String(coin.poolAddress));
    }
  }
  for (const [mint, poolAddress] of listed) {
    const { graduatedPool } = await loadCurve(connection, { mint, poolAddress });
    const curve = await claimCurveFees(connection, new PublicKey(poolAddress), vault);
    if (curve.owed > 5_000_000n) {
      await spend(`${sol(curve.owed)} SOL collected from ${mint}`, curve.instructions);
    }
    const pool = graduatedPool ? await poolFeeInstructions(connection, graduatedPool, vault) : [];
    if (pool.length > 0) {
      await spend(`Pool fees collected from ${mint}`, pool);
    }
  }
  say(`Treasury holds ${sol(await connection.getBalance(vault))} SOL.`);
}

type Share = { mint: string; run: number; wallet: string; lamports: string };
/** "pending" is written before money moves, so a crash can never lead to paying twice. */
type Ledger = Record<string, string>;
const LEDGER = join(FOLDER, "paid.json");
const shareId = ({ mint, run, wallet }: Share) => `${mint}:${run}:${wallet}`;
const readLedger = (): Ledger =>
  existsSync(LEDGER) ? JSON.parse(readFileSync(LEDGER, "utf8")) : {};
const writeLedger = (ledger: Ledger) =>
  writeFileSync(LEDGER, JSON.stringify(ledger, null, 2), { mode: 0o600 });

async function payout(): Promise<void> {
  const { vault } = addresses();
  const { unpaid } = await api("admin/report");
  const listed: Share[] = Array.isArray(unpaid) ? unpaid : [];
  const ledger = readLedger();
  if (Object.values(ledger).includes("pending")) {
    throw new Error(
      `An earlier payout was interrupted. Check the vault on solscan.io, then set or remove its "pending" lines in ${LEDGER}.`,
    );
  }
  const tell = (share: Share, signature: string) =>
    api("admin/paid", { mint: share.mint, run: share.run, wallet: share.wallet, signature });
  const shares: Share[] = [];
  for (const share of listed) {
    const signature = ledger[shareId(share)];
    if (signature) {
      await tell(share, signature);
    } else {
      shares.push(share);
    }
  }
  const total = shares.reduce((sum, { lamports }) => sum + BigInt(lamports), 0n);
  say(`${shares.length} shares, ${sol(total)} SOL in all.`);
  const held = BigInt(await connection.getBalance(vault));
  if (held < total + BigInt(VAULT_SEED_LAMPORTS)) {
    throw new Error(`The treasury holds ${sol(held)} SOL. Collect fees first.`);
  }
  for (let i = 0; i < shares.length; i += 8) {
    const batch = shares.slice(i, i + 8);
    const mark = (value: string) => {
      for (const share of batch) {
        ledger[shareId(share)] = value;
      }
      writeLedger(ledger);
    };
    mark("pending");
    const signature = await spend(
      `${batch.length} survivors paid`,
      batch.map(({ wallet, lamports }) =>
        SystemProgram.transfer({
          fromPubkey: vault,
          toPubkey: new PublicKey(wallet),
          lamports: BigInt(lamports),
        }),
      ),
    );
    mark(signature);
    for (const share of batch) {
      await tell(share, signature);
    }
  }
}

async function report(): Promise<void> {
  const { health, events, owedLamports, unpaid } = await api("admin/report");
  for (const { service, ok, since, detail } of Array.isArray(health) ? health : []) {
    say(
      `${ok ? "up  " : "DOWN"} ${service} since ${new Date(since * 1e3).toUTCString()} (${detail})`,
    );
  }
  for (const { day, name, count } of Array.isArray(events) ? events : []) {
    say(`${day}  ${String(name).padEnd(18)} ${count}`);
  }
  say(`Owed to survivors: ${sol(BigInt(String(owedLamports)))} SOL`);
  say(`Payouts waiting: ${Array.isArray(unpaid) ? unpaid.length : 0}`);
}

const UPGRADEABLE_LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");

/**
 * Who can still change a deployed program: its upgrade key, or null once it is final.
 * Upgradeable loader layouts: program = [u32 2, programdata address]; programdata =
 * [u32 3, u64 slot, u8 has-authority, authority].
 */
async function upgradeAuthority(program: PublicKey): Promise<PublicKey | null> {
  const found = await connection.getAccountInfo(program);
  if (!found?.owner.equals(UPGRADEABLE_LOADER) || found.data.readUInt32LE(0) !== 2) {
    throw new Error(`${program.toBase58()} is not an upgradeable-loader program.`);
  }
  const dataAddress = new PublicKey(found.data.subarray(4, 36));
  const programData = await connection.getAccountInfo(dataAddress);
  if (programData?.data.readUInt32LE(0) !== 3) {
    throw new Error(`No program data for ${program.toBase58()}.`);
  }
  return programData.data[12] === 1 ? new PublicKey(programData.data.subarray(13, 45)) : null;
}

/**
 * D21: once the expiry hook is deployed, every launch moves to a Token-2022 config that names it.
 * Safe to repeat. Needs HOOK_PROGRAM, the deployed program's id; checks it is executable first.
 */
async function hook(): Promise<void> {
  const program = process.env["HOOK_PROGRAM"];
  if (!program) {
    throw new Error(
      "Deploy the hook first, then run: HOOK_PROGRAM=<program id> bun scripts/go-live.ts hook",
    );
  }
  const hookProgram = new PublicKey(program);
  const deployed = await connection.getAccountInfo(hookProgram);
  if (!deployed?.executable) {
    throw new Error(`${program} is not a deployed program on this network.`);
  }
  await showAddresses();
  const operator = treasury();
  // D21 (2026-12-22): the treasury key holds the upgrade key during the window, then it is final.
  const authority = await upgradeAuthority(hookProgram);
  if (authority && !authority.equals(operator.publicKey)) {
    throw new Error(
      `The hook's upgrade key is ${authority.toBase58()}, not the treasury. Deploy it with the treasury key.`,
    );
  }
  say(authority ? "Hook upgrade key  treasury (window open)" : "Hook upgrade key  none (final)");
  const vault = operator.publicKey;
  const config = key("config-hook");
  say(`Hooked settings  ${config.publicKey.toBase58()}`);
  if (!(await exists(config.publicKey))) {
    const instructions = await createConfigInstructions(connection, {
      tier: "HIGH",
      vault,
      config: config.publicKey,
      payer: operator.publicKey,
      hookProgram,
    });
    await send("hooked HIGH settings created", operator, instructions, [config]);
  }
  const report = await verifyCurveConfig(connection, {
    config: config.publicKey.toBase58(),
    tier: "HIGH",
    treasuryVault: vault.toBase58(),
    hookProgram: hookProgram.toBase58(),
  });
  for (const { label, ok, found } of report.checks) {
    say(`${ok ? "ok  " : "BAD "} hooked: ${label}: ${found}`);
  }
  if (!report.ok) {
    throw new Error("The hooked settings do not match what we publish. Launches stay as they are.");
  }
  if (rehearsing) {
    say("\nRehearsal passed. Nothing was sent and no setting was changed.");
    return;
  }
  setVars({
    MEEMS_HOOK_PROGRAM: hookProgram.toBase58(),
    MEEMS_DBC_HOOK: config.publicKey.toBase58(),
  });
  say(
    "\nHooked settings check out. wrangler.jsonc is updated; deploy the site to switch launches.",
  );
  if (authority) {
    say(
      `When the window closes, lock it for good:\n  solana program set-upgrade-authority ${hookProgram.toBase58()} --final --keypair <treasury key>`,
    );
  }
}

const commands: Readonly<Record<string, () => Promise<unknown> | undefined>> = {
  hook,
  keys: () => {
    makeKeys();
    return showAddresses();
  },
  check,
  rehearse,
  send: goLive,
  collect,
  payout,
  report,
};

export async function main(name = "check"): Promise<void> {
  const run = Object.hasOwn(commands, name) ? commands[name] : undefined;
  if (!run) {
    throw new Error(`Use one of: ${Object.keys(commands).join(", ")}`);
  }
  await run();
}
