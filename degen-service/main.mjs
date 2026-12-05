#!/usr/bin/env node
// Degen server-side service. Default is dry-run and disabled.
import {randomUUID} from 'node:crypto';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadCustodialWallet, readEnv} from './lib/custody.mjs';
import {quote, prepareSwap, signAndSend, solUsdPrice} from './lib/jupiter.mjs';
import {scanDegen} from './lib/scanner.mjs';
import {sendDegen,openMessage,closeMessage} from './lib/notify.mjs';
import {tokenPairs, bestPair, rugReport} from '../degen-lab/lib/sources.mjs';
import {normalizeCandidate, scoreCandidate} from '../degen-lab/lib/score.mjs';

const ROOT = import.meta.dirname;
const CONFIG = join(ROOT, 'config.json');
const STATE = join(ROOT, 'state.json');
const config = JSON.parse(readFileSync(CONFIG, 'utf8'));
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {positions: [], createdAt: new Date().toISOString()};
const saveState = () => writeFileSync(STATE, JSON.stringify(state, null, 2));
const env = readEnv(process.env.REWARDS_ENV || '/etc/jamddmaj-rewards/rewards.env');
const rpcUrl = process.env.SOLANA_RPC_URL || env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const openPositions = () => state.positions.filter(p => p.status === 'OPEN');
const liveAllowed = () => config.enabled === true && config.mode === 'live' && process.argv.includes('--confirm');

function wallet() {
  return loadCustodialWallet({
    email: config.email,
    envPath: process.env.REWARDS_ENV || '/etc/jamddmaj-rewards/rewards.env',
    dbPath: process.env.REWARDS_DB || '/var/lib/jamddmaj-rewards/rewards.sqlite'
  });
}

function printRows(rows) {
  console.log('DEGEN', new Date().toISOString(), config.mode, config.enabled ? 'ENABLED' : 'DISABLED');
  console.log('score  safe  mom  liqUSD   LP%   top10  symbol');
  for (const row of rows.slice(0, 10)) {
    const c = row.candidate, s = row.scores;
    console.log(`${String(s.degenScore).padStart(5)} ${String(s.safetyScore).padStart(5)} ${String(s.momentumScore).padStart(4)} ${String(Math.round(c.liquidityUsd)).padStart(8)} ${String(c.lpLockedPct == null ? '?' : Math.round(c.lpLockedPct)).padStart(5)} ${String(Math.round(c.top10Pct)).padStart(6)}  ${c.symbol} ${s.autoEligible ? 'AUTO' : s.paperEligible ? 'PAPER' : 'REJECT'} ${s.gateReasons?.[0] || ''}`);
  }
}

async function chooseCandidate() {
  const rows = await scanDegen(12);
  printRows(rows);
  return rows.find(row => row.scores.autoEligible) || null;
}

async function planBuy(row, owner) {
  if (!row) throw new Error('NO_AUTO_CANDIDATE');
  const c = row.candidate;
  const usdPrice = await solUsdPrice();
  const lamports = Math.max(1_000_000, Math.floor(Number(config.amountUsd) / usdPrice * 1e9));
  const q = await quote({inputMint: 'So11111111111111111111111111111111111111112', outputMint: c.mint, amount: lamports, slippageBps: Number(config.slippageBps || 150)});
  const prepared = await prepareSwap({quoteResponse: q, userPublicKey: owner});
  return {candidate: c, lamports, solUsdPrice: usdPrice, quote: q, prepared};
}

async function buy() {
  if (openPositions().length >= Number(config.maxOpen || 1)) {
    console.log('max open reached', openPositions().length);
    return;
  }
  const owner = wallet();
  const row = await chooseCandidate();
  if (!row) { console.log('no auto candidate'); return; }
  if (state.positions.some(p => p.mint === row.candidate.mint)) { console.log('token already traded; cooldown'); return; }
  const today = new Date().toISOString().slice(0, 10);
  const spentToday = state.positions.filter(p => String(p.openedAt || '').startsWith(today)).reduce((n, p) => n + Number(p.usd || 0), 0);
  if (spentToday + Number(config.amountUsd) > Number(config.maxDailyUsd || 2)) { console.log('daily budget reached', spentToday); return; }
  const plan = await planBuy(row, owner.address);
  console.log('BUY PLAN', JSON.stringify({
    symbol: plan.candidate.symbol, mint: plan.candidate.mint, amountUsd: Number(config.amountUsd),
    solLamports: plan.lamports, expectedTokens: plan.quote.outAmount,
    decimals: plan.candidate.decimals, takeProfitPct: Number(config.takeProfitPct), stopLossPct: Number(config.stopLossPct)
  }, null, 2));
  if (!liveAllowed()) {
    console.log('DRY-RUN: not signed, not sent. Use mode=live enabled=true and --confirm to execute.');
    return;
  }
  const sent = await signAndSend({swapTransaction: plan.prepared.swapTransaction, keypair: owner.keypair, rpcUrl});
  const position = {
    id: randomUUID(), mint: plan.candidate.mint, symbol: plan.candidate.symbol,
    decimals: plan.candidate.decimals, amountRaw: plan.quote.outAmount,
    entryPriceUsd: plan.candidate.priceUsd, usd: Number(config.amountUsd),
    takeProfitPct: Number(config.takeProfitPct), stopLossPct: Number(config.stopLossPct),
    maxHoldMinutes: Number(config.maxHoldMinutes), openedAt: new Date().toISOString(),
    buySignature: sent.signature, status: 'OPEN'
  };
  state.positions.push(position); saveState();
  void sendDegen(openMessage(position)).then(result => { if (!result.ok) console.log('notify failed', result.error); }).catch(() => {});
  console.log('BOUGHT', sent.signature, sent.confirmed ? 'confirmed' : 'pending');
}

async function monitor() {
  const owner = wallet();
  for (const position of openPositions()) {
    const pair = bestPair(await tokenPairs(position.mint));
    const price = Number(pair?.priceUsd);
    if (!(price > 0)) continue;
    const pnlPct = ((price - position.entryPriceUsd) / position.entryPriceUsd) * 100;
    position.lastPriceUsd = price; position.lastPnlPct = Number(pnlPct.toFixed(2));
    const age = (Date.now() - Date.parse(position.openedAt)) / 60000;
    const reason = pnlPct >= position.takeProfitPct ? 'TAKE_PROFIT' : pnlPct <= -position.stopLossPct ? 'STOP_LOSS' : age >= position.maxHoldMinutes ? 'TIME_EXIT' : null;
    console.log(position.symbol, 'pnl%', position.lastPnlPct, 'age', Math.round(age), reason || 'hold');
    if (!reason) continue;
    const q = await quote({
      inputMint: position.mint, outputMint: 'So11111111111111111111111111111111111111112',
      amount: String(position.amountRaw), slippageBps: Number(config.slippageBps || 150)
    });
    const prepared = await prepareSwap({quoteResponse: q, userPublicKey: owner.address});
    if (!liveAllowed()) {
      position.status = 'DRY_CLOSED'; position.closeReason = reason; position.pnlPct = position.lastPnlPct; position.closedAt = new Date().toISOString();
      console.log('DRY-RUN sell plan', position.symbol, reason, 'expected SOL', q.outAmount);
      continue;
    }
    const sent = await signAndSend({swapTransaction: prepared.swapTransaction, keypair: owner.keypair, rpcUrl});
    position.status = 'CLOSED'; position.closeReason = reason; position.pnlPct = position.lastPnlPct;
    position.closedAt = new Date().toISOString(); position.sellSignature = sent.signature;
    void sendDegen(closeMessage(position)).then(result => { if (!result.ok) console.log('notify failed', result.error); }).catch(() => {});
    console.log('SOLD', position.symbol, sent.signature);
  }
  saveState();
}

async function main() {
  const command = process.argv[2] || 'status';
  if (command === 'status') {
    console.log(JSON.stringify({mode: config.mode, enabled: config.enabled, email: config.email, positions: state.positions, rpcUrl: rpcUrl.replace(/\/\/.*@/, '//***@')}, null, 2));
    return;
  }
  if (command === 'scan') { printRows(await scanDegen(12)); return; }
  if (command === 'plan') {
    const owner = wallet();
    const row = await chooseCandidate();
    const plan = await planBuy(row, owner.address);
    console.log(JSON.stringify({symbol: plan.candidate.symbol, mint: plan.candidate.mint, amountUsd: config.amountUsd, solLamports: plan.lamports, expectedTokens: plan.quote.outAmount, decimals: plan.candidate.decimals, swapPrepared: Boolean(plan.prepared.swapTransaction)}, null, 2));
    return;
  }
  if (command === 'plan-mint') {
    const mint = String(process.argv[3] || '').trim();
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) throw new Error('MINT_REQUIRED');
    const owner = wallet();
    const [pairs, rug] = await Promise.all([tokenPairs(mint), rugReport(mint)]);
    const pair = bestPair(pairs);
    if (!pair) throw new Error('NO_PAIR');
    const candidate = normalizeCandidate({mint, profile: {}, pair, rug});
    const scores = scoreCandidate(candidate);
    if (!scores.autoEligible) throw new Error('NOT_AUTO_ELIGIBLE:' + (scores.gateReasons?.[0] || ''));
    const plan = await planBuy({candidate, scores}, owner.address);
    console.log(JSON.stringify({symbol: plan.candidate.symbol, mint, amountUsd: config.amountUsd, solLamports: plan.lamports, expectedTokens: plan.quote.outAmount, decimals: plan.candidate.decimals, swapPrepared: Boolean(plan.prepared.swapTransaction), autoEligible: true}, null, 2));
    return;
  }
  if (command === 'buy') { await buy(); return; }
  if (command === 'monitor') { await monitor(); return; }
  if (command === 'run') {
    await buy();
    await monitor();
    return;
  }
  throw new Error('unknown command: ' + command);
}

main().catch(error => { console.error('DEGEN_ERROR', String(error?.message || error).slice(0, 240)); process.exitCode = 1; });
