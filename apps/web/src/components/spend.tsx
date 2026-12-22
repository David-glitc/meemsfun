"use client";

import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useId, useState } from "react";
import { Sol } from "@/components/sol";
import { formatTokenAmount, formatUnits, parseUnits } from "@/lib/format";
import { amountFor, formatUsd, type Token, usdOf, useSolPrice, WSOL } from "@/lib/money";
import { type Held, walletTokensQuery } from "@/lib/wallet-tokens";

const PICKS = ["10", "25", "50", "100"] as const;
const USD_DECIMALS = 6;
/** Left behind by Max, so the wallet can still pay Solana's own fees. */
const KEEP_LAMPORTS = 10_000_000n;

const PLAIN_SOL: Token = {
  mint: WSOL,
  symbol: "SOL",
  name: "Solana",
  decimals: 9,
  icon: "https://coin-images.coingecko.com/coins/images/21629/large/solana.jpg",
  price: null,
};

/** The unit is kept with the words, so a price that comes or goes never changes what they typed. */
type Typed = { readonly text: string; readonly unit: "USD" | "TOKEN" };

export type Spend = {
  readonly token: Token;
  readonly tokens: readonly Held[];
  readonly typed: Typed;
  /** In the token's base units. Null when the words are not an amount, zero when there are none. */
  readonly amount: bigint | null;
  readonly held: bigint | null;
  readonly tooMuch: boolean;
  readonly loading: boolean;
  readonly failed: boolean;
  readonly type: (text: string) => void;
  readonly dollars: (text: string) => void;
  readonly max: () => void;
  readonly pick: (mint: string) => void;
  readonly clear: () => void;
};

/** What somebody wants to spend: dollars typed, any token they hold, whole units out. */
export function useSpend(wallet: string): Spend {
  const held = useQuery(walletTokensQuery(wallet));
  const [mint, setMint] = useState(WSOL);
  const [typed, setTyped] = useState<Typed>({ text: "", unit: "USD" });
  const tokens = held.data ?? [];
  const mine = tokens.find((token) => token.mint === mint);
  const price = useSolPrice();
  const token = mine ?? { ...PLAIN_SOL, price };
  const unit = typed.text === "" ? (token.price === null ? "TOKEN" : "USD") : typed.unit;
  const value =
    typed.text === "" ? 0n : parseUnits(typed.text, unit === "USD" ? USD_DECIMALS : token.decimals);
  const amount = value === null || unit === "TOKEN" ? value : amountFor(value, token);
  return {
    token,
    tokens,
    typed: { text: typed.text, unit },
    amount,
    held: mine?.amount ?? null,
    tooMuch: amount !== null && mine !== undefined && amount > mine.amount,
    loading: wallet !== "" && held.isPending,
    failed: held.isError,
    type: (text) => setTyped({ text: text.replace(",", ".").replace(/[^\d.]/g, ""), unit }),
    dollars: (text) => setTyped({ text, unit: "USD" }),
    max: () => {
      const spare = mine?.amount ?? 0n;
      const most = token.mint === WSOL ? spare - KEEP_LAMPORTS : spare;
      setTyped({
        text: formatUnits(most > 0n ? most : 0n, token.decimals, token.decimals).replaceAll(
          ",",
          "",
        ),
        unit: "TOKEN",
      });
    },
    pick: (next) => {
      setMint(next);
      // Dollars carry over to another token. An amount of the old token means nothing in the new one.
      setTyped(unit === "USD" ? typed : { text: "", unit });
    },
    clear: () => setTyped({ text: "", unit: "USD" }),
  };
}

export function TokenIcon({ token }: { readonly token: Pick<Token, "icon" | "symbol"> }) {
  const [broken, setBroken] = useState(false);
  return token.icon && !broken ? (
    // biome-ignore lint/performance/noImgElement: token pictures come from other sites
    <img
      className="token-icon"
      src={token.icon}
      alt=""
      width={28}
      height={28}
      onError={() => setBroken(true)}
    />
  ) : (
    <span
      className="token-icon"
      aria-hidden="true"
    >
      {token.symbol.charAt(0)}
    </span>
  );
}

/** Amount, quick picks, and which of their tokens to pay with. */
export function SpendField({
  spend,
  label,
  disabled = false,
}: {
  readonly spend: Spend;
  readonly label: string;
  readonly disabled?: boolean;
}): ReactNode {
  const id = useId();
  const [choosing, setChoosing] = useState(false);
  const { token, tokens, typed, amount, held } = spend;
  const usd = typed.unit === "USD";
  const worth = amount === null || amount === 0n ? null : usdOf(amount, token);
  const other =
    amount === null || amount === 0n ? null : usd ? (
      <>
        {formatTokenAmount(amount, token.decimals)} {token.mint === WSOL ? <Sol /> : token.symbol}
      </>
    ) : (
      worth !== null && formatUsd(worth)
    );
  return (
    <div className="amount spend">
      <label htmlFor={id}>{label}</label>
      <div className="spend-line">
        <div className="amount-line">
          {usd && <span aria-hidden="true">$</span>}
          <input
            id={id}
            className="num"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={typed.text}
            disabled={disabled || spend.loading}
            aria-label={`${label}, in ${usd ? "US dollars" : token.symbol}`}
            aria-invalid={spend.tooMuch || amount === null}
            onChange={(event) => spend.type(event.target.value)}
          />
        </div>
        <button
          type="button"
          className="token-button"
          disabled={disabled || tokens.length === 0}
          aria-expanded={choosing}
          onClick={() => setChoosing(!choosing)}
        >
          <TokenIcon
            key={token.mint}
            token={token}
          />
          {token.symbol}
        </button>
      </div>
      <p className="quiet num spend-also">
        <span>{other || " "}</span>
        {held !== null && (
          <span>
            You have {formatTokenAmount(held, token.decimals)} {token.symbol}
          </span>
        )}
      </p>
      {choosing ? (
        <ul className="token-list">
          {tokens.map((option) => {
            const value = usdOf(option.amount, option);
            return (
              <li key={option.mint}>
                <button
                  type="button"
                  aria-pressed={option.mint === token.mint}
                  onClick={() => {
                    spend.pick(option.mint);
                    setChoosing(false);
                  }}
                >
                  <TokenIcon token={option} />
                  <span>
                    <strong>{option.symbol}</strong>
                    <span className="quiet">{option.name}</span>
                  </span>
                  <span className="num token-worth">
                    <strong>{value === null ? "No price" : formatUsd(value)}</strong>
                    <span className="quiet">
                      {formatTokenAmount(option.amount, option.decimals)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="amount-picks num">
          {token.price !== null &&
            PICKS.map((pick) => (
              <button
                key={pick}
                type="button"
                disabled={disabled}
                onClick={() => spend.dollars(pick)}
              >
                ${pick}
              </button>
            ))}
          <button
            type="button"
            disabled={disabled || !held}
            onClick={spend.max}
          >
            Max
          </button>
        </div>
      )}
      {spend.failed && <p role="alert">Your balances did not load. SOL still works.</p>}
    </div>
  );
}
