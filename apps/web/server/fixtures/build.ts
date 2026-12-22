/** Hand-built getTransaction results in the jsonParsed shape Solana documents. */
import { SUPPLY_BASE_UNITS } from "@meems/protocol/launchpad";
import { base58Encode, WSOL } from "../keys.ts";

const SYSTEM = "11111111111111111111111111111111";
const MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const DBC = "dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN";
const FEE = 5_000;

const keys = (list: readonly string[]) => list.map((pubkey) => ({ pubkey, signer: false }));

export function restreamTx(r: {
  readonly payer: string;
  readonly at: number;
  readonly memo: string;
  readonly transfers: readonly { readonly to: string; readonly lamports: bigint }[];
}): unknown {
  return {
    blockTime: r.at,
    slot: 1,
    meta: { err: null, fee: FEE, preBalances: [0], postBalances: [0], innerInstructions: [] },
    transaction: {
      message: {
        accountKeys: keys([r.payer]),
        instructions: [
          ...r.transfers.map((t) => ({
            program: "system",
            programId: SYSTEM,
            parsed: {
              type: "transfer",
              info: { source: r.payer, destination: t.to, lamports: Number(t.lamports) },
            },
          })),
          { program: "spl-memo", programId: MEMO, parsed: r.memo },
        ],
      },
    },
  };
}

/** A swap against a DBC pool paid in native SOL. Positive `tokens` is a buy. */
export function tradeTx(t: {
  readonly wallet: string;
  readonly mint: string;
  readonly baseVault: string;
  readonly quoteVault: string;
  readonly at: number;
  readonly tokens: bigint;
  readonly lamports: bigint;
  /** SOL the trader sends beside the swap. */
  readonly pays?: readonly { readonly to: string; readonly lamports: bigint }[];
}): unknown {
  const pays = t.pays ?? [];
  const paid = pays.reduce((sum, { lamports }) => sum + lamports, 0n);
  const start = 10n ** 18n;
  const balance = (accountIndex: number, mint: string, owner: string, amount: bigint) => ({
    accountIndex,
    mint,
    owner,
    uiTokenAmount: { amount: amount.toString() },
  });
  const money = 10n ** 12n;
  const balances = (tokens: bigint, lamports: bigint) => [
    balance(1, t.mint, t.wallet, start + tokens),
    balance(2, t.mint, "pool", start - tokens),
    balance(3, WSOL, "pool", money + lamports),
  ];
  return {
    blockTime: t.at,
    slot: 1,
    meta: {
      err: null,
      fee: FEE,
      preBalances: [Number(money), 1, 1, 1],
      postBalances: [Number(money - t.lamports - paid) - FEE, 1, 1, 1],
      innerInstructions: [],
      preTokenBalances: balances(0n, 0n),
      postTokenBalances: balances(t.tokens, t.lamports),
    },
    transaction: {
      message: {
        accountKeys: keys([t.wallet, "tokens", t.baseVault, t.quoteVault]),
        instructions: pays.map(({ to, lamports }) => ({
          programId: "11111111111111111111111111111111",
          parsed: {
            type: "transfer",
            info: { source: t.wallet, destination: to, lamports: Number(lamports) },
          },
        })),
      },
    },
  };
}

/** Meteora DBC initialize_virtual_pool_with_spl_token. */
export function launchTx(l: {
  readonly config: string;
  readonly creator: string;
  readonly mint: string;
  readonly pool: string;
  readonly baseVault: string;
  readonly quoteVault: string;
  readonly name: string;
  readonly symbol: string;
  readonly uri: string;
  readonly at: number;
  /** A first buy executed in the same launch transaction. */
  readonly firstBuy?: {
    readonly tokens: bigint;
    readonly lamports: bigint;
  };
  /** A hooked launch (D21): the hook program, and the stop time written, if any. */
  readonly hook?: { readonly program: string; readonly expiresAt: number | null };
}): unknown {
  const strings = [l.name, l.symbol, l.uri].flatMap((s) => {
    const bytes = new TextEncoder().encode(s);
    const length = new Uint8Array(4);
    new DataView(length.buffer).setUint32(0, bytes.length, true);
    return [...length, ...bytes];
  });
  const discriminator = l.hook
    ? [182, 13, 233, 177, 42, 145, 135, 2]
    : [140, 85, 215, 176, 102, 54, 104, 79];
  const data = base58Encode(new Uint8Array([...discriminator, ...strings]));
  const accounts = [
    l.config,
    "authority",
    l.creator,
    l.mint,
    WSOL,
    l.pool,
    l.baseVault,
    l.quoteVault,
    ...(l.hook ? [l.hook.program] : []),
  ];
  const expiry = new Uint8Array(9);
  expiry[0] = 0xee;
  new DataView(expiry.buffer).setBigInt64(1, BigInt(l.hook?.expiresAt ?? 0), true);
  const setExpiry =
    l.hook && l.hook.expiresAt !== null
      ? [
          {
            programId: l.hook.program,
            accounts: [l.creator, l.mint, "metas", "record", "11111111111111111111111111111111"],
            data: base58Encode(expiry),
          },
        ]
      : [];
  const firstBuy = l.firstBuy;
  const money = 10n ** 12n;
  const balance = (accountIndex: number, mint: string, owner: string, amount: bigint) => ({
    accountIndex,
    mint,
    owner,
    uiTokenAmount: { amount: amount.toString() },
  });
  // Launch transactions create both vaults fresh. Their opening balances are the bought tokens
  // and the SOL paid; the rest of the fixed supply stays in the base vault.
  const openingBalances = (tokens: bigint, lamports: bigint) => [
    balance(1, l.mint, l.creator, tokens),
    balance(2, l.mint, "pool", SUPPLY_BASE_UNITS - tokens),
    balance(3, WSOL, "pool", lamports),
  ];
  return {
    blockTime: l.at,
    slot: 1,
    meta: {
      err: null,
      fee: FEE,
      preBalances: firstBuy ? [Number(money), 1, 1, 1] : [0],
      postBalances: firstBuy ? [Number(money - firstBuy.lamports) - FEE, 1, 1, 1] : [0],
      innerInstructions: [],
      ...(firstBuy
        ? {
            preTokenBalances: [],
            postTokenBalances: openingBalances(firstBuy.tokens, firstBuy.lamports),
          }
        : {}),
    },
    transaction: {
      message: {
        accountKeys: keys(
          firstBuy ? [l.creator, "tokens", l.baseVault, l.quoteVault] : [l.creator],
        ),
        instructions: [{ programId: DBC, accounts, data }, ...setExpiry],
      },
    },
  };
}

/** A wallet burning its own tokens with burnChecked (Token-2022). */
export function burnTx(b: {
  readonly wallet: string;
  readonly mint: string;
  readonly tokens: bigint;
  readonly at: number;
  readonly authority?: string;
}): unknown {
  return {
    blockTime: b.at,
    slot: 1,
    meta: { err: null, fee: FEE, preBalances: [1], postBalances: [1], innerInstructions: [] },
    transaction: {
      message: {
        accountKeys: keys([b.wallet]),
        instructions: [
          {
            program: "spl-token",
            programId: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
            parsed: {
              type: "burnChecked",
              info: {
                account: "tokens",
                mint: b.mint,
                authority: b.authority ?? b.wallet,
                tokenAmount: { amount: b.tokens.toString(), decimals: 6 },
              },
            },
          },
        ],
      },
    },
  };
}
