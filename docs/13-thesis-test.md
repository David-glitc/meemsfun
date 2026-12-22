# 13. Does the ending work? A brute-force test

**Status:** evidence (2026-12-17). Run it again with `bun scripts/thesis.ts 5000`.

**The thesis:** a meemcoin that ends, and pays whoever stayed, makes people stay and leaves them better off than an endless one.

**The test:** 5,000 simulated coins per row (over 100,000 in all), with the fee and payout code from `packages/protocol`. Nobody is assumed loyal. In the last quarter everybody who is watching compares what selling pays now with what staying should pay, and takes the bigger one.

## What held up

- **The books balance.** In every coin, payouts plus dust equal the pot exactly. No run paid out more than it took.
- **Fake volume loses money.** Somebody who is the creator and the only survivor, buying from themselves, pays 2.75 SOL per 100 and gets at most 1.10 back.

## What did not

- **The pot is too small to make people stay.** Today it is worth about **13%** of what the people still holding could get by selling just before zero. With everything on the creator side sent to the pot it is about 26%.
- So people who watch the clock sell before it runs out, and the ones left are mostly people who were not looking. About 9% of buyers stay to zero.
- **Fewer people end up ahead than in an endless coin:** about 34% against 43%. The fee and the rush to the exit cost more than the pot returns. The endless coin here has no rug, which flatters it.

## It depends on who is watching

The crowd is made up, so the test was repeated with different ones.

| Crowd | Stay to zero | Pot against selling | Stayers better off |
| --- | --- | --- | --- |
| 40% watch the clock, few flippers | 38% | 2% | 0% |
| 40% watch, mostly flippers | 21% | 5% | 0% |
| 80% watch (main case) | 9% | 13% | 2% |
| Everybody watches | under 1% | about 287% | 99% |

That is the real shape of it. **As a way to make a crowd hold, the thesis fails in every case tried. As a game for the last few, it works:** once nearly everybody has left, the pot is worth more than the bag, and the ones who stay do very well. "Stay last, get paid" is true. "Everybody who holds gets paid well" is not, and no page should say it.

## Changes worth trying

| Change, main case | Pot against selling | Stayers better off | Buyers who end ahead | Cost |
| --- | --- | --- | --- | --- |
| Today | 13% | 2% | 34% | |
| Graves feed the next pot, 25% of the MEEMS cut | 27% | 6% | 34% | A quarter of MEEMS revenue |
| Selling in the last quarter pays 10% to the pot | 111% | 53% | 31% | A late fee on selling |
| The SOL behind the coin is shared out at zero | 112% | 61% | 36% | Needs our own audited program |

The late-seller rule helps stayers most without a new program, but it takes from the people who leave, so fewer buyers end ahead overall. With only 40% watching it lifts the pot to just 17% to 28%. It can also be avoided by selling outside MEEMS.

Sharing out the SOL at zero is the only change that helped stayers and buyers as a whole.

**Recommendation:** launch the first coins as they are, measure, then decide D19 with real numbers. Plan the program for the long run.

## What this cannot tell us

Real people are not this model. It cannot show that a clock brings more buyers, that stories travel further, or that anybody enjoys it. The crowd, the turnover and the size of buys are assumptions, not measurements. Only the first real launches can answer that: measure the share of buyers still holding at zero, the pot against the last exit value, and how many come back for a second coin.
