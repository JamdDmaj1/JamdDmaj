# Degen paper research (read-only)

## First sample

Two candidates were closed by the paper Take Profit rule:

| Symbol | Entry | Exit | P&L | Safety | LP locked | Top-10 | 5m pressure |
|---|---:|---:|---:|---:|---:|---:|---|
| PQSB | 0.00005524 | 0.00008472 | +53.37% | 85 | 100% | 20% | sell pressure (PAPER only) |
| NONCE | 0.00004109 | 0.00006034 | +46.85% | 85 | 100% | 22% | positive (AUTO) |

QBTC remained open at +3.71% at the first checkpoint. These are **paper results**, not real fills. They include 2% simulated slippage and a 0.5% fee; they do not include real priority fees, MEV or failed transactions.

## Rejected patterns

Tokens with top-10 holders above 70–98% or liquidity below $4,000 were rejected.
Several also carried a RugCheck “Low Liquidity” danger flag.

## Current filter

A token needs all of the following for AUTO:

- Solana mainnet pair with liquidity >= $8,000.
- LP locked >= 85%.
- Mint authority and freeze authority disabled.
- Top-10 non-insider holders <= 40%.
- At least one website/X/Telegram link.
- No critical RugCheck risk.
- 5m buys >= 5m sells × 1.05.

PAPER mode drops only the 5m buy-pressure requirement so it can collect evidence on borderline tokens. This is why PQSB was paper-only.

## Next evidence needed

- At least 30 closed paper trades before tuning thresholds.
- Separate false positives (rugs, liquidity drains) from missed winners.
- Record time-to-TP and maximum adverse excursion.
- Test whether X/community presence predicts outcomes or only confirms marketing.

## Safety

No wallet key, signing or transaction is used by this lab. No real money.
