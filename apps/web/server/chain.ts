/**
 * Reads launches, trades and restreams out of confirmed transactions (getTransaction, jsonParsed).
 * Nothing here trusts the client: every value comes from the transaction itself.
 */
import {
  grossFromSellProceeds,
  parseRestreamMemo,
  type RestreamIntent,
  restreamPrice,
  SUPPLY_BASE_UNITS,
  splitCurveTrade,
  splitRestream,
  survivalFromBuyFee,
} from "@meems/protocol/launchpad";
import { HttpError, isRecord, type Json } from "./http.ts";
import { base58Decode, base58Encode, WSOL } from "./keys.ts";

const DBC_PROGRAM = "dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN";
const PUMP_PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
const PUMP_AMM_PROGRAM = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
const MEMO_PROGRAMS = [
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo",
];

type Instruction = {
  readonly programId: string;
  readonly accounts: readonly string[];
  readonly data: Uint8Array;
  readonly parsed: unknown;
};

type TokenBalance = {
  readonly index: number;
  readonly mint: string;
  readonly owner: string;
  readonly amount: bigint;
};

export type ChainTx = {
  readonly signature: string;
  readonly at: number;
  readonly slot: number;
  readonly fee: bigint;
  readonly keys: readonly string[];
  readonly top: readonly Instruction[];
  readonly inner: readonly Instruction[];
  readonly preLamports: readonly bigint[];
  readonly postLamports: readonly bigint[];
  readonly preTokens: readonly TokenBalance[];
  readonly postTokens: readonly TokenBalance[];
};

const unreadable = (): HttpError =>
  new HttpError(502, "Solana sent a transaction we cannot read. Try again.");

function list(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) {
    throw unreadable();
  }
  return value;
}

function whole(value: unknown): bigint {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw unreadable();
  }
  return BigInt(value);
}

const isString = (value: unknown): value is string => typeof value === "string";

function instruction(value: unknown): Instruction {
  if (!isRecord(value) || typeof value["programId"] !== "string") {
    throw unreadable();
  }
  const { accounts, data } = value;
  return {
    programId: value["programId"],
    accounts: Array.isArray(accounts) ? accounts.filter(isString) : [],
    data: (typeof data === "string" ? base58Decode(data) : null) ?? new Uint8Array(),
    parsed: value["parsed"],
  };
}

function tokenBalances(value: unknown): TokenBalance[] {
  return (Array.isArray(value) ? value : []).flatMap((entry: unknown) => {
    const amount = isRecord(entry) && isRecord(entry["uiTokenAmount"]) && entry["uiTokenAmount"];
    if (
      !isRecord(entry) ||
      !amount ||
      typeof entry["accountIndex"] !== "number" ||
      typeof entry["mint"] !== "string" ||
      typeof entry["owner"] !== "string" ||
      typeof amount["amount"] !== "string" ||
      !/^\d+$/.test(amount["amount"])
    ) {
      return [];
    }
    return {
      index: entry["accountIndex"],
      mint: entry["mint"],
      owner: entry["owner"],
      amount: BigInt(amount["amount"]),
    };
  });
}

/** Parses a getTransaction result. Throws when it is missing, failed or malformed. */
export function parseTransaction(signature: string, result: unknown): ChainTx {
  if (result === null) {
    throw new HttpError(404, "Solana has not confirmed that transaction yet. Try again shortly.");
  }
  const meta = isRecord(result) ? result["meta"] : null;
  const transaction = isRecord(result) ? result["transaction"] : null;
  const message = isRecord(transaction) ? transaction["message"] : null;
  if (!isRecord(result) || !isRecord(meta) || !isRecord(message)) {
    throw unreadable();
  }
  if (meta["err"] !== null) {
    throw new HttpError(422, "That transaction failed on Solana");
  }
  const keys = list(message["accountKeys"]).map((key) => {
    if (!isRecord(key) || typeof key["pubkey"] !== "string") {
      throw unreadable();
    }
    return key["pubkey"];
  });
  const inner = Array.isArray(meta["innerInstructions"]) ? meta["innerInstructions"] : [];
  return {
    signature,
    at: Number(whole(result["blockTime"])),
    slot: Number(whole(result["slot"])),
    fee: whole(meta["fee"]),
    keys,
    top: list(message["instructions"]).map(instruction),
    inner: inner.flatMap((group: unknown) =>
      isRecord(group) ? list(group["instructions"]).map(instruction) : [],
    ),
    preLamports: list(meta["preBalances"]).map(whole),
    postLamports: list(meta["postBalances"]).map(whole),
    preTokens: tokenBalances(meta["preTokenBalances"]),
    postTokens: tokenBalances(meta["postTokenBalances"]),
  };
}

const startsWith = (data: Uint8Array, prefix: readonly number[]): boolean =>
  prefix.every((byte, i) => data[i] === byte);

/** Reads `count` Borsh strings after an 8-byte discriminator, and the offset that follows. */
function borshStrings(data: Uint8Array, count: number): { values: string[]; end: number } {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const values: string[] = [];
  let offset = 8;
  for (let i = 0; i < count; i += 1) {
    if (offset + 4 > data.length) {
      throw unreadable();
    }
    const length = view.getUint32(offset, true);
    offset += 4;
    if (length > 1_000 || offset + length > data.length) {
      throw unreadable();
    }
    values.push(new TextDecoder().decode(data.subarray(offset, offset + length)));
    offset += length;
  }
  return { values, end: offset };
}

export type LaunchFacts = {
  readonly mint: string;
  readonly creator: string;
  readonly name: string;
  readonly symbol: string;
  readonly uri: string;
  readonly pool: string;
  /** DBC only. */
  readonly config: string | null;
  readonly baseVault: string | null;
  readonly quoteVault: string | null;
  /** D21: the expiry hook the coin runs and the end time written into it at launch. */
  readonly hook?: { readonly program: string; readonly expiresAt: number };
};

const DBC_CREATE = [140, 85, 215, 176, 102, 54, 104, 79];
/** initialize_virtual_pool_with_token2022_transfer_hook: the same first eight accounts. */
const DBC_CREATE_HOOKED = [182, 13, 233, 177, 42, 145, 135, 2];
/** The expiry hook's own instruction tag. */
const SET_EXPIRY_TAG = 0xee;
const PUMP_CREATE = [24, 30, 200, 40, 5, 28, 7, 119];
const PUMP_CREATE_V2 = [214, 144, 76, 236, 95, 139, 49, 180];

/** The coin created by this transaction on Meteora DBC or pump.fun. */
export function readLaunch(tx: ChainTx, venue: "MEEMS" | "PUMP"): LaunchFacts {
  const all = [...tx.top, ...tx.inner];
  const created =
    venue === "MEEMS"
      ? all.filter(
          (ix) =>
            ix.programId === DBC_PROGRAM &&
            (startsWith(ix.data, DBC_CREATE) || startsWith(ix.data, DBC_CREATE_HOOKED)),
        )
      : all.filter(
          (ix) =>
            ix.programId === PUMP_PROGRAM &&
            (startsWith(ix.data, PUMP_CREATE) || startsWith(ix.data, PUMP_CREATE_V2)),
        );
  const ix = created[0];
  if (!ix || created.length > 1) {
    throw new HttpError(422, "That transaction does not create exactly one coin here");
  }
  const { values, end } = borshStrings(ix.data, 3);
  const [name = "", symbol = "", uri = ""] = values;
  if (venue === "PUMP") {
    const [mint, , pool] = ix.accounts;
    const creator = ix.data.subarray(end, end + 32);
    if (!mint || !pool || creator.length !== 32) {
      throw unreadable();
    }
    return {
      mint,
      creator: base58Encode(creator),
      name,
      symbol,
      uri,
      pool,
      config: null,
      baseVault: null,
      quoteVault: null,
    };
  }
  const [config, , creator, mint, quoteMint, pool, baseVault, quoteVault] = ix.accounts;
  if (!config || !creator || !mint || !pool || !baseVault || !quoteVault) {
    throw unreadable();
  }
  if (quoteMint !== WSOL) {
    throw new HttpError(422, "MEEMS coins trade against SOL. That launch does not.");
  }
  const facts = { mint, creator, name, symbol, uri, pool, config, baseVault, quoteVault };
  if (!startsWith(ix.data, DBC_CREATE_HOOKED)) {
    return facts;
  }
  const program = ix.accounts[8];
  if (!program) {
    throw unreadable();
  }
  return { ...facts, hook: { program, expiresAt: readExpiry(tx, program, mint) } };
}

/** The end time the launch wrote into the hook. Exactly one, for this mint, in this transaction. */
function readExpiry(tx: ChainTx, program: string, mint: string): number {
  const set = tx.top.filter(
    (ix) =>
      ix.programId === program &&
      ix.data.length === 9 &&
      ix.data[0] === SET_EXPIRY_TAG &&
      ix.accounts[1] === mint,
  );
  const ix = set[0];
  if (!ix || set.length > 1) {
    throw new HttpError(422, "That launch did not set when its coin stops trading");
  }
  const view = new DataView(ix.data.buffer, ix.data.byteOffset, ix.data.byteLength);
  const expiresAt = view.getBigInt64(1, true);
  if (expiresAt <= 0n || expiresAt > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw unreadable();
  }
  return Number(expiresAt);
}

/** The two token accounts of the pool a coin trades in. */
export type Vaults = { readonly base: string; readonly quote: string };

export type TradeFacts = {
  readonly wallet: string;
  readonly side: "BUY" | "SELL";
  readonly tokens: bigint;
  readonly lamports: bigint;
  /** Survival share of the fee this trade paid to our pool; zero on other venues. */
  readonly survivalLamports: bigint /** Paid straight to the creator by this buy. */;
  readonly creatorLamports: bigint;
};

const abs = (value: bigint): bigint => (value < 0n ? -value : value);
const least = (a: bigint, b: bigint): bigint => (a < b ? a : b);

/** Signed token change of one account, by address. */
function vaultDelta(tx: ChainTx, vault: string): bigint {
  const at = (balances: readonly TokenBalance[]): bigint =>
    balances.find((b) => tx.keys[b.index] === vault)?.amount ?? 0n;
  return at(tx.postTokens) - at(tx.preTokens);
}

/** Signed SOL change of a wallet and every token account it owns, before the network fee. */
function solDelta(tx: ChainTx, wallet: string): bigint {
  const owned = new Set(
    [...tx.preTokens, ...tx.postTokens].filter((b) => b.owner === wallet).map((b) => b.index),
  );
  owned.add(0);
  let delta = tx.fee;
  for (const index of owned) {
    delta += (tx.postLamports[index] ?? 0n) - (tx.preLamports[index] ?? 0n);
  }
  return delta;
}

/**
 * What the fee payer bought or sold of `mint`. On MEEMS pools both legs are capped by what moved
 * through the pool itself, so a private transfer between two wallets is not a trade.
 */
export function readTrade(
  tx: ChainTx,
  mint: string,
  pools: readonly Vaults[],
  payees?: { readonly creator: string; readonly vault: string },
): TradeFacts {
  const wallet = tx.keys[0];
  if (!wallet) {
    throw unreadable();
  }
  const held = (balances: readonly TokenBalance[]): bigint =>
    balances.reduce((sum, b) => (b.mint === mint && b.owner === wallet ? sum + b.amount : sum), 0n);
  const tokenDelta = held(tx.postTokens) - held(tx.preTokens);
  const lamportDelta = solDelta(tx, wallet);
  const side = tokenDelta > 0n ? "BUY" : "SELL";
  if (tokenDelta === 0n || lamportDelta === 0n || lamportDelta > 0n === tokenDelta > 0n) {
    throw new HttpError(422, "That transaction is not a trade of this coin for SOL");
  }
  if (pools.length === 0) {
    const onPump = [...tx.top, ...tx.inner].some(
      (ix) => ix.programId === PUMP_PROGRAM || ix.programId === PUMP_AMM_PROGRAM,
    );
    if (!onPump) {
      throw new HttpError(422, "That transaction did not trade on pump.fun");
    }
    return {
      wallet,
      side,
      tokens: abs(tokenDelta),
      lamports: abs(lamportDelta),
      survivalLamports: 0n,
      creatorLamports: 0n,
    };
  }
  let poolTokens = 0n;
  let poolLamports = 0n;
  for (const pool of pools) {
    poolTokens += vaultDelta(tx, pool.base);
    poolLamports += vaultDelta(tx, pool.quote);
  }
  const opposite =
    side === "BUY" ? poolTokens < 0n && poolLamports > 0n : poolTokens > 0n && poolLamports < 0n;
  if (!opposite) {
    throw new HttpError(422, "That transaction did not trade in this coin's pool");
  }
  const gross = side === "BUY" ? poolLamports : grossFromSellProceeds(-poolLamports);
  const buyFee = side === "BUY" && payees ? readBuyFee(tx, wallet, payees) : NO_FEE;
  return {
    wallet,
    side,
    tokens: least(abs(tokenDelta), abs(poolTokens)),
    lamports: least(abs(lamportDelta), abs(poolLamports) + buyFee.paid),
    survivalLamports: splitCurveTrade(gross).survivalPart + buyFee.survival,
    creatorLamports: buyFee.creator,
  };
}

/**
 * The creator's first buy inside a MEEMS launch transaction. Both curve vaults are created in
 * that same transaction, so their opening balances are the bought tokens and SOL paid, not a
 * negative movement from a previous balance. The rest of the supply must still sit in the base
 * vault, which ties the transaction to one real curve launch.
 */
export function readLaunchBuy(
  tx: ChainTx,
  facts: LaunchFacts,
  payees?: { readonly creator: string; readonly vault: string },
): TradeFacts | null {
  const pool = facts.baseVault;
  const quote = facts.quoteVault;
  const wallet = tx.keys[0];
  if (!pool || !quote || !wallet || wallet !== facts.creator) {
    return null;
  }
  const held = (balances: readonly TokenBalance[]): bigint =>
    balances.reduce(
      (sum, b) => (b.mint === facts.mint && b.owner === wallet ? sum + b.amount : sum),
      0n,
    );
  const tokens = held(tx.postTokens) - held(tx.preTokens);
  const lamports = vaultDelta(tx, quote);
  const poolTokens = vaultDelta(tx, pool);
  if (
    tokens <= 0n ||
    lamports <= 0n ||
    poolTokens <= 0n ||
    poolTokens + tokens !== SUPPLY_BASE_UNITS
  ) {
    return null;
  }
  const buyFee = payees ? readBuyFee(tx, wallet, payees) : NO_FEE;
  return {
    wallet,
    side: "BUY",
    tokens,
    lamports: lamports + buyFee.paid,
    survivalLamports: splitCurveTrade(lamports).survivalPart + buyFee.survival,
    creatorLamports: buyFee.creator,
  };
}

const NO_FEE = { paid: 0n, survival: 0n, creator: 0n };

/** The MEEMS fee paid beside a buy. Buys made outside MEEMS have none. */
function readBuyFee(
  tx: ChainTx,
  wallet: string,
  { creator, vault }: { readonly creator: string; readonly vault: string },
): typeof NO_FEE {
  // A restream pays the same two wallets, and that money is counted when the restream is recorded.
  if (tx.top.some((ix) => MEMO_PROGRAMS.includes(ix.programId))) {
    return NO_FEE;
  }
  const toVault = paidTo(tx, wallet, vault);
  const toCreator = creator === vault ? 0n : paidTo(tx, wallet, creator);
  return {
    paid: toCreator + toVault,
    survival: survivalFromBuyFee(toCreator, toVault),
    creator: toCreator,
  };
}

/** Mints whose balance changed for the fee payer. */
export function touchedMints(tx: ChainTx): string[] {
  const wallet = tx.keys[0];
  return [
    ...new Set(
      [...tx.preTokens, ...tx.postTokens]
        .filter((b) => b.owner === wallet && b.mint !== WSOL)
        .map((b) => b.mint),
    ),
  ];
}

/** The single restream memo in this transaction. */
export function readRestreamIntent(tx: ChainTx): RestreamIntent {
  const memos = tx.top.flatMap((ix) => {
    const memo = MEMO_PROGRAMS.includes(ix.programId) && isString(ix.parsed) ? ix.parsed : null;
    const intent = memo === null ? null : parseRestreamMemo(memo);
    return intent ? [intent] : [];
  });
  const [intent] = memos;
  if (!intent || memos.length > 1) {
    throw new HttpError(422, "That transaction is not a restream");
  }
  return intent;
}

export type RestreamFacts = {
  readonly payer: string;
  readonly price: bigint;
  readonly survivalLamports: bigint;
};

function transfer(
  ix: Instruction,
): { source: string; destination: string; lamports: bigint } | null {
  const parsed: unknown = ix.parsed;
  const info = isRecord(parsed) && parsed["type"] === "transfer" ? parsed["info"] : null;
  if (
    ix.programId !== "11111111111111111111111111111111" ||
    !isRecord(info) ||
    typeof info["source"] !== "string" ||
    typeof info["destination"] !== "string"
  ) {
    return null;
  }
  return {
    source: info["source"],
    destination: info["destination"],
    lamports: whole(info["lamports"]),
  };
}

/** SOL sent by plain top-level transfers from one wallet to another. */
function paidTo(tx: ChainTx, source: string, destination: string): bigint {
  return tx.top.reduce((sum, ix) => {
    const sent = transfer(ix);
    return sent?.source === source && sent.destination === destination ? sum + sent.lamports : sum;
  }, 0n);
}

/** Checks that the fee payer sent exactly the price of `run` to the creator and the vault. */
export function readRestreamPayment(
  tx: ChainTx,
  run: number,
  creator: string,
  vault: string,
): RestreamFacts {
  const payer = tx.keys[0];
  if (!payer) {
    throw unreadable();
  }
  const price = restreamPrice(run);
  const split = splitRestream(price);
  const paid = (destination: string): bigint => paidTo(tx, payer, destination);
  const correct =
    creator === vault
      ? paid(vault) === price
      : paid(creator) === split.creatorPart && paid(vault) === split.vaultTransfer;
  if (!correct) {
    throw new HttpError(422, "The restream payment does not match the price of this run");
  }
  return { payer, price, survivalLamports: split.survivalPart };
}

export type PoolState = {
  readonly quoteReserve: bigint;
  readonly sqrtPrice: bigint;
  readonly migrated: boolean;
};

function base64Bytes(account: unknown, owner: string): DataView | null {
  if (!isRecord(account) || account["owner"] !== owner || !Array.isArray(account["data"])) {
    return null;
  }
  const raw: unknown = account["data"][0];
  return typeof raw === "string"
    ? new DataView(Uint8Array.from(atob(raw), (c) => c.charCodeAt(0)).buffer)
    : null;
}

const u128 = (view: DataView, offset: number): bigint =>
  view.getBigUint64(offset, true) | (view.getBigUint64(offset + 8, true) << 64n);

function keyAt(view: DataView, offset: number): string {
  return base58Encode(new Uint8Array(view.buffer, offset, 32));
}

/** A DBC VirtualPool account (Meteora IDL, PoolState layout). */
export function readCurvePool(account: Json | null, mint: string): PoolState | null {
  const view = base64Bytes(account, DBC_PROGRAM);
  if (!view || view.byteLength < 306 || keyAt(view, 136) !== mint) {
    return null;
  }
  return {
    quoteReserve: view.getBigUint64(240, true),
    sqrtPrice: u128(view, 280),
    migrated: view.getUint8(305) === 1,
  };
}

/** A DAMM v2 Pool account, for the coin and SOL in that order. */
export function readGraduatedPool(
  account: Json | null,
  mint: string,
  program: string,
): { readonly sqrtPrice: bigint; readonly vaults: Vaults } | null {
  const view = base64Bytes(account, program);
  if (!view || view.byteLength < 472 || keyAt(view, 168) !== mint || keyAt(view, 200) !== WSOL) {
    return null;
  }
  return {
    sqrtPrice: u128(view, 456),
    vaults: { base: keyAt(view, 232), quote: keyAt(view, 264) },
  };
}

/** Lamports for `tokens` base units at a Q64.64 square-root price. */
export function valueAt(sqrtPrice: bigint, tokens: bigint): bigint {
  return (tokens * sqrtPrice * sqrtPrice) >> 128n;
}

/** USD per whole coin as a decimal string, from micro-USD per SOL. Coins have 6 decimals. */
export function usdPrice(sqrtPrice: bigint, solMicroUsd: bigint): string {
  const scaled = (sqrtPrice * sqrtPrice * solMicroUsd * 1_000n) >> 128n;
  const digits = scaled.toString().padStart(13, "0");
  return `${digits.slice(0, -12)}.${digits.slice(-12)}`.replace(/\.?0+$/, "");
}

const TOKEN_PROGRAMS: ReadonlySet<string> = new Set([
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
]);

export type BurnFacts = { readonly wallet: string; readonly mint: string; readonly tokens: bigint };

/**
 * The tokens the fee payer burned in this transaction, signed by them, of exactly one mint.
 * A burn is not a transfer, so it goes through after zero even on a coin the hook has frozen.
 */
export function readBurn(tx: ChainTx): BurnFacts {
  const wallet = tx.keys[0];
  if (!wallet) {
    throw unreadable();
  }
  const burned = new Map<string, bigint>();
  for (const ix of [...tx.top, ...tx.inner]) {
    const parsed = ix.parsed;
    if (!TOKEN_PROGRAMS.has(ix.programId) || !isRecord(parsed) || !isRecord(parsed["info"])) {
      continue;
    }
    const { type } = parsed;
    const info = parsed["info"];
    if (type !== "burn" && type !== "burnChecked") {
      continue;
    }
    const checked = isRecord(info["tokenAmount"]) ? info["tokenAmount"]["amount"] : undefined;
    const amount = type === "burn" ? info["amount"] : checked;
    const mint = info["mint"];
    if (info["authority"] !== wallet || typeof mint !== "string") {
      continue;
    }
    if (typeof amount !== "string" || !/^\d{1,30}$/.test(amount)) {
      throw unreadable();
    }
    burned.set(mint, (burned.get(mint) ?? 0n) + BigInt(amount));
  }
  const [first, ...others] = [...burned.entries()];
  if (!first || others.length > 0 || first[1] <= 0n) {
    throw new HttpError(422, "That transaction does not burn one meemcoin from your wallet");
  }
  return { wallet, mint: first[0], tokens: first[1] };
}
