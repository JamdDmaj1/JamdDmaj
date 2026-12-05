# Degen Lab (research only)

This directory is a local, read-only research lab for a future Degen section.
It does **not** sign, send, buy, sell, or move funds.

## Run

```bash
node degen-lab/scan.mjs 12
```

It reads public DexScreener token profiles/boosts, reads the best Solana pair,
checks RugCheck's mint/freeze/LP/holder/risk report, and scores candidates for:

- mint and freeze authority disabled
- LP locked percentage
- top-10 holder concentration
- liquidity and age
- 5m/1h buy pressure and volume/liquidity
- website/X/community links
- RugCheck risk flags

Only candidates passing the conservative filter get a **paper entry** of $10
with 2% slippage and 0.5% fee. No wallet is involved.

## Output

JSON snapshots are written to `degen-lab/out/`. They are research records, not
trade recommendations. A score is not a guarantee and new tokens can lose
100% quickly.

## Next stages

1. Forward-test paper entries with TP/SL/timeout and log outcomes.
2. Validate deposits/withdrawals/swaps in the native wallet on a physical
   Android device.
3. Only then design an explicitly approved automation permission for Degen.
