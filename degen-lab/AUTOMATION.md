# Degen automation boundary

## What the native wallet does today

- The private key stays inside Android hardware-backed storage.
- JavaScript can only read the public account and open the native screen.
- Sending and swapping happen inside `NativeWalletActivity`.
- Each send/swap requires an explicit biometric prompt.
- No key or signature is exported to the web layer.

Therefore an automatic Degen buy cannot be implemented by calling the current
JavaScript plugin in the background.

## Required design for the same native wallet

A bounded native Degen session, with all of this enforced inside Android:

1. User configures amount per buy, take-profit %, stop-loss %, max budget and
   session duration.
2. One biometric prompt starts the session. It must explicitly say that the
   wallet may sign automatic buys during that window.
3. The decrypted key exists only in native memory for the session; it is never
   written to the browser, logs or files.
4. A foreground service watches the scanner, enforces the budget, signs at most
   one buy per allowed token, and closes at the configured take-profit.
5. The session ends on timeout, budget exhaustion, app kill or manual stop.
6. The key is wiped from memory when the session ends.

This is the only design that keeps the same native wallet while allowing auto
buys without asking for a fingerprint on every trade.

## Alternative

Use the server-custodial Gmail wallet for Degen auto-buys. That wallet can sign
server-side, but it is a different address from the native wallet. It would need
explicit user consent and separate funding.

## Current status

The paper engine, scanner and risk gates are implemented in `degen-lab/`.
The native session service is not implemented. No real auto-buy is enabled.
