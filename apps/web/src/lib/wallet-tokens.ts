/** Everything a wallet could pay with, the most valuable first. */
import { queryOptions } from "@tanstack/react-query";
import { toBigInt } from "@/lib/format";
import { loadTokens, type Token, USDC, USDT, usdOf, WSOL } from "@/lib/money";

export type Held = Token & { readonly amount: bigint };

type Json = Readonly<Record<string, unknown>>;
const isJson = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const inside = (value: unknown, ...path: readonly string[]): unknown =>
  path.reduce<unknown>((at, key) => (isJson(at) ? at[key] : undefined), value);

const PROGRAMS = [
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
] as const;
/** Shown even with nothing in them, because people look for them. */
const ALWAYS = [WSOL, USDC, USDT] as const;
/** Two pages of prices. A wallet can hold thousands of airdrops, and the feed is shared. */
const MOST = 60;
/** Airdropped dust is left out: one cent, in millionths of a dollar. */
const DUST = 10_000n;

async function rpc(method: string, params: readonly unknown[]): Promise<unknown> {
  const reply = await fetch("/api/rpc", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const body: unknown = await reply.json().catch(() => null);
  const value = inside(body, "result", "value");
  if (!reply.ok || value === undefined) {
    throw new Error("Your balances did not load. Try again.");
  }
  return value;
}

/** Adds up token accounts by mint. NFTs (no decimals, one of them) are not money. */
export function sumAccounts(accounts: readonly unknown[]): ReadonlyMap<string, bigint> {
  const held = new Map<string, bigint>();
  for (const account of accounts) {
    const info = inside(account, "account", "data", "parsed", "info");
    const mint = inside(info, "mint");
    const amount = inside(info, "tokenAmount", "amount");
    const decimals = inside(info, "tokenAmount", "decimals");
    const units = toBigInt(typeof amount === "string" ? amount : null);
    if (typeof mint === "string" && units > 0n && !(decimals === 0 && units === 1n)) {
      held.set(mint, (held.get(mint) ?? 0n) + units);
    }
  }
  return held;
}

export function rank(tokens: readonly Token[], held: ReadonlyMap<string, bigint>): readonly Held[] {
  const always: readonly string[] = ALWAYS;
  return tokens
    .map((token) => {
      const amount = held.get(token.mint) ?? 0n;
      return { token: { ...token, amount }, usd: usdOf(amount, token) ?? 0n };
    })
    .filter(({ token, usd }) => usd >= DUST || always.includes(token.mint))
    .sort((a, b) => (a.usd === b.usd ? 0 : a.usd > b.usd ? -1 : 1))
    .map(({ token }) => token);
}

export const walletTokensQuery = (wallet: string) =>
  queryOptions({
    queryKey: ["balance", wallet, "tokens"],
    queryFn: async () => {
      const [lamports, ...lists] = await Promise.all([
        rpc("getBalance", [wallet]),
        // Public endpoints often refuse this call. Then the SOL balance still shows, without the
        // list of other tokens, rather than the whole balance staying blank.
        ...PROGRAMS.map((programId) =>
          rpc("getTokenAccountsByOwner", [wallet, { programId }, { encoding: "jsonParsed" }]).catch(
            () => [],
          ),
        ),
      ]);
      const held = new Map(sumAccounts(lists.flatMap((list) => (Array.isArray(list) ? list : []))));
      // Wrapped SOL is not spendable as SOL, so only the plain balance counts.
      held.set(WSOL, typeof lamports === "number" ? BigInt(lamports) : 0n);
      const mints = [...new Set<string>([...ALWAYS, ...held.keys()])].slice(0, MOST);
      return rank(await loadTokens(mints), held);
    },
    enabled: wallet !== "",
    staleTime: 20_000,
  });
