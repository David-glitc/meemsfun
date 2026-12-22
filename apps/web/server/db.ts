/** The launchpad's tables. Money and token amounts are decimal text, because SQLite numbers reach JS as doubles. */
export type SqlValue = string | number | null | ArrayBuffer;
export type Row = Readonly<Record<string, unknown>>;

/** The one SQL operation we need, so tests can run on bun:sqlite. */
export type Db = {
  all(query: string, ...params: readonly SqlValue[]): Row[];
  transaction<T>(work: () => T): T;
};

export const SCHEMA: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS coins (
    mint TEXT PRIMARY KEY, venue TEXT NOT NULL, name TEXT NOT NULL, symbol TEXT NOT NULL,
    meem TEXT NOT NULL, creator TEXT NOT NULL, created_at INTEGER NOT NULL, tier TEXT,
    pool TEXT NOT NULL, base_vault TEXT, quote_vault TEXT, launch_signature TEXT NOT NULL UNIQUE,
    graduated INTEGER NOT NULL DEFAULT 0, graduated_pool TEXT, graduated_base_vault TEXT,
    graduated_quote_vault TEXT, quote_reserve TEXT, sqrt_price TEXT, chain_at INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS runs (
    mint TEXT NOT NULL, number INTEGER NOT NULL, started_at INTEGER NOT NULL, ends_at INTEGER NOT NULL,
    pot TEXT NOT NULL, finalised_at INTEGER, remainder TEXT, PRIMARY KEY (mint, number))`,
  "CREATE INDEX IF NOT EXISTS runs_open ON runs (finalised_at, ends_at)",
  `CREATE TABLE IF NOT EXISTS trades (
    signature TEXT PRIMARY KEY, mint TEXT NOT NULL, wallet TEXT NOT NULL, side TEXT NOT NULL,
    tokens TEXT NOT NULL, lamports TEXT NOT NULL, at INTEGER NOT NULL, slot INTEGER NOT NULL,
    copied_from TEXT, survival TEXT NOT NULL, run_number INTEGER)`,
  "CREATE INDEX IF NOT EXISTS trades_mint ON trades (mint, at)",
  "CREATE INDEX IF NOT EXISTS trades_wallet ON trades (wallet, at)",
  "CREATE INDEX IF NOT EXISTS trades_at ON trades (at)",
  // Pool swaps read from Solana for display. Kept separate so they never change holdings or pots.
  `CREATE TABLE IF NOT EXISTS market_trades (
    signature TEXT PRIMARY KEY, mint TEXT NOT NULL, wallet TEXT NOT NULL, side TEXT NOT NULL,
    tokens TEXT NOT NULL, lamports TEXT NOT NULL, at INTEGER NOT NULL, slot INTEGER NOT NULL,
    read_at INTEGER NOT NULL)`,
  "CREATE INDEX IF NOT EXISTS market_trades_mint ON market_trades (mint, at)",
  "CREATE INDEX IF NOT EXISTS market_trades_at ON market_trades (at)",
  // Ledger trades that were swaps read from the coin's pool rather than made in MEEMS (D24).
  "CREATE TABLE IF NOT EXISTS pool_trades (signature TEXT PRIMARY KEY)",
  // D23: burns verified on Solana, one row per transaction. Badges only.
  "CREATE TABLE IF NOT EXISTS burns (signature TEXT PRIMARY KEY, wallet TEXT NOT NULL, mint TEXT NOT NULL, tokens TEXT NOT NULL, share_bps INTEGER NOT NULL, at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS burns_wallet ON burns (wallet, mint)",
  `CREATE TABLE IF NOT EXISTS shortfalls (
    mint TEXT NOT NULL, wallet TEXT NOT NULL, at INTEGER NOT NULL, balance TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS positions (
    mint TEXT NOT NULL, wallet TEXT NOT NULL, tokens TEXT NOT NULL, cost TEXT NOT NULL,
    realised TEXT NOT NULL, run_number INTEGER NOT NULL, exposure TEXT NOT NULL, held INTEGER NOT NULL,
    span_from INTEGER, longest INTEGER NOT NULL, settled_at INTEGER NOT NULL,
    sold_untracked INTEGER NOT NULL, PRIMARY KEY (mint, wallet))`,
  "CREATE INDEX IF NOT EXISTS positions_wallet ON positions (wallet)",
  `CREATE TABLE IF NOT EXISTS results (
    mint TEXT NOT NULL, run_number INTEGER NOT NULL, wallet TEXT NOT NULL, exposure TEXT NOT NULL,
    held INTEGER NOT NULL, survived INTEGER NOT NULL, king INTEGER NOT NULL, payout TEXT NOT NULL,
    PRIMARY KEY (mint, run_number, wallet))`,
  "CREATE INDEX IF NOT EXISTS results_wallet ON results (wallet)",
  `CREATE TABLE IF NOT EXISTS restreams (
    signature TEXT PRIMARY KEY, mint TEXT NOT NULL, run_number INTEGER NOT NULL, payer TEXT NOT NULL,
    lamports TEXT NOT NULL, at INTEGER NOT NULL, applied INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS profiles (
    wallet TEXT PRIMARY KEY, handle TEXT NOT NULL UNIQUE, bio TEXT, x_handle TEXT, avatar_url TEXT,
    joined_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS follows (
    follower TEXT NOT NULL, target TEXT NOT NULL, PRIMARY KEY (follower, target))`,
  "CREATE INDEX IF NOT EXISTS follows_target ON follows (target)",
  `CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, mint TEXT NOT NULL, wallet TEXT NOT NULL, text TEXT NOT NULL,
    at INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0)`,
  "CREATE INDEX IF NOT EXISTS comments_mint ON comments (mint, id)",
  // A moving reaction posted with a comment, by its id in src/lib/reactions.ts.
  "CREATE TABLE IF NOT EXISTS comment_reactions (comment_id INTEGER PRIMARY KEY, reaction TEXT NOT NULL)",
  `CREATE TABLE IF NOT EXISTS nonces (
    wallet TEXT NOT NULL, nonce TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (wallet, nonce))`,
  `CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, target TEXT NOT NULL, wallet TEXT NOT NULL,
    reason TEXT NOT NULL, at INTEGER NOT NULL, UNIQUE (kind, target, wallet))`,
  `CREATE TABLE IF NOT EXISTS media (
    hash TEXT PRIMARY KEY, type TEXT NOT NULL, bytes BLOB NOT NULL, at INTEGER NOT NULL,
    hidden INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS media_meta (
    id TEXT PRIMARY KEY, mime TEXT NOT NULL, size INTEGER NOT NULL, chunk_size INTEGER NOT NULL,
    chunk_count INTEGER NOT NULL, at INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS media_chunks (
    id TEXT NOT NULL, idx INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY (id, idx))`,
  `CREATE TABLE IF NOT EXISTS metadata (
    hash TEXT PRIMARY KEY, body TEXT NOT NULL, meem TEXT NOT NULL, run_tier TEXT, at INTEGER NOT NULL)`,
  // How a coin's creator shares the MEEMS fee. No row means the standard split.
  `CREATE TABLE IF NOT EXISTS splits (
    mint TEXT PRIMARY KEY, creator_bps INTEGER NOT NULL)`,
  // A launch an agent filled in over MCP. Somebody still has to open it and sign.
  `CREATE TABLE IF NOT EXISTS launch_drafts (
    id TEXT PRIMARY KEY, agent TEXT NOT NULL, body TEXT NOT NULL, at INTEGER NOT NULL)`,
  // A draft made with an agent key belongs to that key's wallet: only it gets the agent's name.
  "CREATE TABLE IF NOT EXISTS draft_owners (id TEXT PRIMARY KEY, wallet TEXT NOT NULL)",
  // Agent keys. Only the SHA-256 of a key is kept, so a database leak gives nobody a working key.
  `CREATE TABLE IF NOT EXISTS agent_keys (
    hash TEXT PRIMARY KEY, wallet TEXT NOT NULL, label TEXT NOT NULL, created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL, last_used INTEGER, revoked INTEGER NOT NULL DEFAULT 0)`,
  "CREATE INDEX IF NOT EXISTS agent_keys_wallet ON agent_keys (wallet)",
  `CREATE TABLE IF NOT EXISTS coin_agents (mint TEXT PRIMARY KEY, agent TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS profile_names (wallet TEXT PRIMARY KEY, name TEXT NOT NULL)`,
  // X accounts proven through sign-in. The old profiles.x_handle was typed in, so it is not shown.
  `CREATE TABLE IF NOT EXISTS x_accounts (
    wallet TEXT PRIMARY KEY, handle TEXT NOT NULL COLLATE NOCASE, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS whitelist (wallet TEXT PRIMARY KEY, at INTEGER NOT NULL)`,
  // Ambassador applications, one per wallet; a new one replaces the old.
  `CREATE TABLE IF NOT EXISTS ambassadors (
    wallet TEXT PRIMARY KEY, x TEXT NOT NULL, telegram TEXT, region TEXT NOT NULL,
    audience TEXT NOT NULL, plan TEXT NOT NULL, at INTEGER NOT NULL)`,
  // What each buy paid straight into the creator's wallet, read from the transaction.
  `CREATE TABLE IF NOT EXISTS creator_fees (
    signature TEXT PRIMARY KEY, mint TEXT NOT NULL, lamports TEXT NOT NULL, at INTEGER NOT NULL)`,
  "CREATE INDEX IF NOT EXISTS creator_fees_mint ON creator_fees (mint)",
  `CREATE TABLE IF NOT EXISTS cache (
    key TEXT PRIMARY KEY, body TEXT NOT NULL, at INTEGER NOT NULL)`,
];

/** Reads typed columns out of untyped rows. A mismatch is a bug in our own schema. */
export function str(row: Row, column: string): string {
  const value = row[column];
  if (typeof value !== "string") {
    throw new Error(`Column ${column} is not text`);
  }
  return value;
}

export function num(row: Row, column: string): number {
  const value = row[column];
  if (typeof value !== "number") {
    throw new Error(`Column ${column} is not a number`);
  }
  return value;
}

export const strOrNull = (row: Row, column: string): string | null =>
  row[column] === null ? null : str(row, column);
export const numOrNull = (row: Row, column: string): number | null =>
  row[column] === null ? null : num(row, column);
export const big = (row: Row, column: string): bigint => BigInt(str(row, column));
