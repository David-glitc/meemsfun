import type { ReactNode } from "react";
import { TokenIcon } from "@/components/spend";
import { KNOWN_TOKENS } from "@/lib/known-tokens";

const OFFERED = ["SOL", "USDC", "USDT", "NVDAx", "TSLAx", "WIF"];
/** Only SOL is live. The others need their own launch settings on Solana first (D18). */
const PAIRS = KNOWN_TOKENS.filter(({ symbol }) => OFFERED.includes(symbol)).map((token) => ({
  token,
  live: token.symbol === "SOL",
}));

/** What the meemcoin trades against. */
export function PairPicker({ symbol }: { readonly symbol: string }): ReactNode {
  return (
    <fieldset className="pairs">
      <legend>Trades against</legend>
      <div className="pairs-row">
        {PAIRS.map(({ token, live }) => (
          <label
            key={token.mint}
            data-live={live}
          >
            <input
              type="radio"
              className="sr-only"
              name="pair"
              defaultChecked={live}
              disabled={!live}
            />
            <TokenIcon token={token} />
            <span>
              <strong>{token.symbol}</strong>
              <span className="quiet">
                {live ? (
                  `$${symbol || "TICKER"} / ${token.symbol}`
                ) : (
                  <span className="soon">Soon</span>
                )}
              </span>
            </span>
          </label>
        ))}
      </div>
      <p className="quiet">More tokens, stocks and other meemcoins come after these.</p>
    </fieldset>
  );
}
