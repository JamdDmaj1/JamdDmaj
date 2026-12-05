// Sends Degen trade alerts through the existing server-side Telegram bridge.
// The bot token stays in Vercel; this service only holds the notify secret.
import {readFileSync} from 'node:fs';
import {readEnv} from './custody.mjs';

const THREAD_ID = 2781;
const ENDPOINT = process.env.DEGEN_NOTIFY_URL || 'https://www.jamddmaj.com/api/live-notify';

function secret() {
  const env = readEnv(process.env.LIVE_ENV || '/etc/jamddmaj-live/live.env');
  return env.JAMDDMAJ_LIVE_NOTIFY_SECRET || process.env.JAMDDMAJ_LIVE_NOTIFY_SECRET || '';
}

export async function sendDegen(text) {
  const key = secret();
  if (!key) return {ok: false, error: 'notify_secret_missing'};
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'x-live-notify-secret': key},
        body: JSON.stringify({text, threadId: THREAD_ID}),
        signal: AbortSignal.timeout(15000)
      });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data?.ok === true) return {ok: true, messageId: data.messageId || null};
      if (attempt === 3) return {ok: false, error: `http_${response.status}`};
    } catch (error) {
      if (attempt === 3) return {ok: false, error: String(error?.message || error)};
    }
    await new Promise(resolve => setTimeout(resolve, attempt * 800));
  }
  return {ok: false, error: 'failed'};
}

export function openMessage(position) {
  return [
    'DEGEN AUTO BUY',
    `Symbol: ${position.symbol}`,
    `Address: ${position.mint}`,
    `Amount: $${Number(position.usd).toFixed(2)}`,
    `Entry: ${Number(position.entryPriceUsd).toPrecision(8)}`,
    `Tokens: ${position.amountRaw} (${position.decimals} decimals)`,
    `Take profit: ${position.takeProfitPct}%`,
    `Stop loss: ${position.stopLossPct}%`,
    `Chart: https://dexscreener.com/solana/${position.mint}`,
    `Tx: ${position.buySignature}`,
    'JamdDmaj · Not financial advice.'
  ].join('\n');
}

export function closeMessage(position) {
  const pnl = Number(position.pnlPct) || 0;
  const estimated = Number(position.usd) * pnl / 100;
  return [
    'DEGEN AUTO CLOSE',
    `Symbol: ${position.symbol}`,
    `Address: ${position.mint}`,
    `Exit: ${Number(position.lastPriceUsd || position.exitPriceUsd || 0).toPrecision(8)}`,
    `PnL: ${pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}% (≈ ${estimated >= 0 ? '+' : ''}$${estimated.toFixed(2)})`,
    `Reason: ${position.closeReason || 'CLOSED'}`,
    `Chart: https://dexscreener.com/solana/${position.mint}`,
    `Tx: ${position.sellSignature || position.buySignature}`,
    'JamdDmaj · Not financial advice.'
  ].join('\n');
}
