# 09 — EVM deployment with a Uniswap v4 expiry hook

**Status:** Proposal with a local prototype in [`contracts/`](../contracts/README.md); unaudited, nothing deployed · **Date:** 2026-12-16 · **Supersedes if accepted:** the "Liquidity is Meteora DAMM v2" rule in `AGENTS.md` (EVM markets only)

## Answer

Yes, it is feasible, and the fit is better than on Solana. A v4 hook can refuse swaps after a timestamp and refuse liquidity withdrawal before it, so expiry is enforced by the pool itself instead of by a MEEMS server key.

**Recommendation: build once, launch on BNB Chain first, then Robinhood Chain.** Base is the fallback if BNB routing disappoints.

## Which chain

DEX volume from DefiLlama, read 2026-12-16. It moves daily; re-check before committing.

| Chain | 30-day DEX volume | 24h DEX volume | 24h Uniswap v4 volume | Read |
| --- | --- | --- | --- | --- |
| Ethereum | $48.7B | $1,608M | $561M | Highest volume, but L1 gas makes small 15-minute markets impractical |
| Base | $33.3B | $992M | $53M | Highest-volume low-fee EVM chain; less of it is on v4 |
| **BNB Chain** | $25.6B | $884M | **$97M** | Most v4 volume of the low-fee chains, and several launchpad hooks already live |
| **Robinhood Chain** | $13.7B | $239M | **$90M** | Memecoin-heavy, v4-native, and home to tokenized stocks |

Official PoolManager addresses ([Uniswap deployments](https://developers.uniswap.org/docs/protocols/v4/deployments)):

| Chain | ID | PoolManager |
| --- | --- | --- |
| BNB Chain | 56 | `0x28e2ea090877bf75740558f6bfb36a5ffee9e9df` |
| Robinhood Chain | 4663 | `0x8366a39cc670b4001a1121b8f6a443a643e40951` |
| Base | 8453 | `0x498581ff718922c3f8e6a244956af099b2652b2b` |
| Base Sepolia (testnet) | 84532 | `0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408` |

## What to borrow from based.bid

Observed in its public launch form: a total fee of up to 10%, divided across routes (creator, rewards, treasury, buybacks and burns, liquidity, custom), a distribution trigger, and an opening anti-snipe fee that decays to the normal fee. Its [docs](https://basedinc.gitbook.io/basedbid/creator-fees-ways-to-earn) describe 1–10% creator fees; its [SDK](https://github.com/basedbid-public/openbid) describes holder rewards paid in tokenized stocks on Robinhood Chain.

| Idea | Take it? |
| --- | --- |
| Fee routes chosen at launch | Yes, but frozen at launch. MEEMS rules are committed before capital enters |
| Decaying anti-snipe fee | Yes, capped, and published on the market page |
| Rewards paid in a chosen asset | Yes, quote asset first; stock tokens only after legal review |
| Buyback and burn | No. Rejected in D2 for market-operation risk |

## Hook design

One immutable hook per chain, one pool and one vault per market, plain ERC-20 with fixed supply and no transfer tax.

| Permission | Purpose |
| --- | --- |
| `beforeInitialize` | Only the MEEMS factory may create a pool, and only after registering its expiry and fee rate. The vault holds the funder and the fee routes |
| `beforeAddLiquidity` | Only the market vault may add liquidity |
| `beforeRemoveLiquidity` | Reverts before expiry; afterwards only the vault may withdraw |
| `beforeSwap` | Reverts at or after expiry; charges the fee when the quote asset is the specified side |
| `afterSwap` | Charges the fee when the quote asset is the unspecified side; otherwise reverts if the pool filled less than the specified amount |
| `beforeSwapReturnsDelta`, `afterSwapReturnsDelta` | Required for the two fee paths above |

v4 encodes permissions in the low bits of the hook address. This set is `0x2ACC` (checked against v4-core v4.0.0), so the deploy salt has to be mined to match.

```text
launch   factory -> token + vault + pool, rules frozen
trade    swap -> hook charges the fee in the quote asset -> claim credited to the vault
expiry   swaps revert from expiresAt onward, with no keeper involved
settle   anyone calls settle(), once: LP principal -> funder, fees -> four routes
claim    wallets claim survival share against a published Merkle root
```

Four rules the prototype had to settle:

- **The pool's own LP fee is zero.** v4 LP fees accrue in whichever asset is sold into the pool, so a non-zero LP fee would pay part of the fee in the meme token. The hook charges the whole fee instead.
- **The rate applies to the gross quote amount:** everything a buyer pays, or everything the pool pays out on a sale. Exact-in and exact-out then cost the same. Fees round up by at most one base unit.
- **Fees are credited as PoolManager claims (ERC-6909), not transferred during the swap.** A direct transfer can fail when the PoolManager holds too little of the quote asset. The vault redeems the claims at settlement, so fee routes are paid after expiry, not during trading.
- **A quote-specified swap fills completely or reverts.** The fee is fixed before the pool trades, so a partial fill would overcharge.

### What gets stronger, and what does not

- **Stronger:** expiry, the liquidity lock, the fee split and the settlement destinations become `ONCHAIN_ENFORCED`. No MEEMS key can end a market early or late. Settlement still needs someone to send the transaction, but anyone can.
- **Unchanged:** a swap hook does not see ordinary token transfers, so balance-time exposure still comes from an indexer and a committed root (D1, option C). That part stays attested: an attestor publishes the root and a separate guardian can veto it for 24 hours. The contract cannot tell a wrong root from a right one. It only guarantees that claims stay within the survival reserve.
- **Unchanged:** the token survives, and anyone can open another pool for it. Holders may be unable to sell after expiry.

## Risks to close first

1. **Routing.** Hooks that return deltas need explicit support from aggregators and interfaces. Confirm quotes work on the target chain before committing, including the revert on partial fills.
2. **Audit.** The hook takes custody of fees and locks principal. No mainnet funds before an external audit.
3. **No pause.** An immutable hook cannot be patched. Decide what HALTED means (D11) before deployment.
4. **Stocks.** Tokenized-stock pairs and rewards carry securities and regional restrictions. Blocked on D9.
5. **Expiry edge.** Block timestamps have small proposer influence. Treat the last block as untrusted.
6. **Residual tokens.** `docs/01-market-lifecycle.md` §5 defaults to burning the meme tokens withdrawn from the pool. The prototype returns them to the funder as the other half of LP principal (D2), because buyback and burn was rejected. The funder can then sell them in any other pool. This needs a recorded decision before testnet.
7. **Missing root.** If the attestor never publishes, or the guardian vetoes every root, the survival reserve stays in the vault. There is no fallback, because any fallback pays someone to withhold the root. Principal and the other three routes are unaffected.
8. **Uniswap's protocol fee.** Uniswap governance can switch on its own fee for any v4 pool. It is charged on the input asset, on top of the MEEMS fee.

## Path

1. Accept or reject this record.
2. ~~Extend `MEEMS.tla` with the swap-revert and liquidity-lock transitions.~~ Done: `Enforcement = "HOOK"`, see [`formal/README.md`](formal/README.md).
3. ~~Foundry prototype with invariant tests: fee conservation, no early withdrawal, no swap after expiry, settle exactly once.~~ Done locally: [`contracts/`](../contracts/README.md).
4. Base Sepolia, then a BNB fork test with real router quotes.
5. External audit, then a capped BNB launch.
