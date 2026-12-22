import { expect, test } from "bun:test";
import { USDC, WSOL } from "./money.ts";
import { rank, sumAccounts } from "./wallet-tokens.ts";

const account = (mint: string, amount: string, decimals = 6) => ({
  account: { data: { parsed: { info: { mint, tokenAmount: { amount, decimals } } } } },
});
const token = (mint: string, price: bigint | null, decimals = 6) => ({
  mint,
  symbol: mint.slice(0, 4),
  name: mint,
  decimals,
  icon: null,
  price,
});

test("token accounts add up by mint, without NFTs or rubbish", () => {
  const held = sumAccounts([
    account("A", "5"),
    account("A", "7"),
    account("NFT", "1", 0),
    account("EMPTY", "0"),
    null,
    { account: {} },
  ]);
  expect([...held]).toEqual([["A", 12n]]);
});

test("the most valuable comes first, dust goes, SOL and USDC always show", () => {
  const dollar = 10n ** 12n;
  const list = rank(
    [
      token(WSOL, 58n * dollar, 9),
      token(USDC, dollar),
      token("DUST", dollar),
      token("BIG", dollar),
    ],
    new Map([
      [WSOL, 100_000_000n],
      ["DUST", 9_000n],
      ["BIG", 900_000_000n],
    ]),
  );
  expect(list.map(({ mint }) => mint)).toEqual(["BIG", WSOL, USDC]);
});
