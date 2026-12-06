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
async function tokenRawBalance(mint, owner) {
  const response = await fetch(rpcUrl, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'getTokenAccountsByOwner', params: [owner, {mint}, {encoding: 'jsonParsed'}]}), signal: AbortSignal.timeout(15000)});
  const data = await response.json();
  return (data?.result?.value || []).reduce((sum, row) => sum + Number(row?.account?.data?.parsed?.info?.tokenAmount?.amount || 0), 0);
}

const openPositions = () => state.positions.filter(p => p.status === 'OPEN');

async function solMarket() {
  try {
    const pair = bestPair(await tokenPairs('So11111111111111111111111111111111111111112'));
    return {change1h: Number(pair?.priceChange?.h1) || 0, change5m: Number(pair?.priceChange?.m5) || 0};
  } catch { return {change1h: 0, change5m: 0}; }
}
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
  return {candidate: c, scores: row.scores, lamports, solUsdPrice: usdPrice, quote: q, prepared};
}

async function buy() {
  if (openPositions().length >= Number(config.maxOpen || 1)) {
    console.log('max open reached', openPositions().length);
    return;
  }
  const owner = wallet();
  const closed = state.positions.filter(p => p.status === 'CLOSED' && p.closedAt).sort((a, b) => Date.parse(b.closedAt) - Date.parse(a.closedAt));
  const lastTwo = closed.slice(0, 2);
  const cooldownMinutes = Number(config.lossStreakCooldownMinutes || 60);
  if (lastTwo.length === 2 && lastTwo.every(p => Number(p.pnlPct) < 0) && Date.now() - Date.parse(lastTwo[0].closedAt) < cooldownMinutes * 60000) {
    console.log('loss streak cooldown', Math.round((Date.now() - Date.parse(lastTwo[0].closedAt)) / 60000), 'minutes');
    return;
  }
  const market = await solMarket();
  if (market.change1h < -3 && market.change5m < -0.5) {
    console.log('market guard: SOL falling', market.change1h.toFixed(2), market.change5m.toFixed(2));
    return;
  }
  const row = await chooseCandidate();
  if (!row) { console.log('no auto candidate'); return; }
  if (state.positions.some(p => p.mint === row.candidate.mint)) { console.log('token already traded; cooldown'); return; }
  const today = new Date().toISOString().slice(0, 10);
  const spentToday = state.positions.filter(p => String(p.openedAt || '').startsWith(today)).reduce((n, p) => n + Number(p.usd || 0), 0);
  if (config.unlimitedDaily !== true && spentToday + Number(config.amountUsd) > Number(config.maxDailyUsd || 2)) { console.log('daily budget reached', spentToday); return; }
  state.watch = state.watch || {};
  const watchedAt = Number(state.watch[row.candidate.mint] || 0);
  if (!watchedAt) { state.watch[row.candidate.mint] = Date.now(); saveState(); console.log('watching confirmation', row.candidate.symbol); return; }
  if (Date.now() - watchedAt < 45000) { console.log('confirmation waiting', row.candidate.symbol, Math.round((Date.now() - watchedAt) / 1000)); return; }
  delete state.watch[row.candidate.mint]; saveState();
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
    entryPriceUsd: plan.candidate.priceUsd, entryLiquidityUsd: plan.candidate.liquidityUsd, entryTop10Pct: plan.candidate.top10Pct, entrySafetyScore: plan.scores?.safetyScore ?? null, entryInsiderPct: plan.candidate.insiderPct ?? null, entryMomentumScore: plan.scores?.momentumScore ?? null, entryDegenScore: plan.scores?.degenScore ?? null, entryChange1h: plan.candidate.change1h, entryChange5m: plan.candidate.change5m, entryBuys5m: plan.candidate.buys5m, entrySells5m: plan.candidate.sells5m, entryPairAddress: plan.candidate.pairAddress, entryVolume1h: plan.candidate.volume1h, usd: Number(config.amountUsd),
    takeProfitPct: Number(config.takeProfitPct), stopLossPct: Number(config.stopLossPct),
    openedAt: new Date().toISOString(),
    buySignature: sent.signature, status: 'OPEN'
  };
  state.positions.push(position); saveState();
  const openNotify = await sendDegen(openMessage(position)).catch(error => ({ok:false,error:String(error?.message||error)}));
  console.log('notify open', openNotify.ok ? 'sent' : 'failed ' + openNotify.error);
  console.log('BOUGHT', sent.signature, sent.confirmed ? 'confirmed' : 'pending');
}

async function emergencySell(id) {
  const position = state.positions.find(item => item.id === id && item.status === 'OPEN');
  if (!position) throw new Error('OPEN_POSITION_NOT_FOUND');
  const owner = wallet();
  const pair = bestPair(await tokenPairs(position.mint));
  const price = Number(pair?.priceUsd || position.lastPriceUsd || 0);
  const pnlPct = position.entryPriceUsd > 0 && price > 0 ? ((price - position.entryPriceUsd) / position.entryPriceUsd) * 100 : Number(position.lastPnlPct || 0);
  const rawBalance = await tokenRawBalance(position.mint, owner.address);
  if (!rawBalance) throw new Error('NO_TOKEN_BALANCE');
  const q = await quote({
    inputMint: position.mint, outputMint: 'So11111111111111111111111111111111111111112',
    amount: String(rawBalance), slippageBps: Math.max(500, Number(config.slippageBps || 150))
  });
  const prepared = await prepareSwap({quoteResponse: q, userPublicKey: owner.address});
  const sent = await signAndSend({swapTransaction: prepared.swapTransaction, keypair: owner.keypair, rpcUrl});
  position.lastPriceUsd = price > 0 ? price : position.lastPriceUsd;
  position.lastPnlPct = Number(pnlPct.toFixed(2));
  position.status = 'CLOSED';
  position.closeReason = 'EMERGENCY_SELL';
  position.pnlPct = position.lastPnlPct;
  position.closedAt = new Date().toISOString();
  position.sellSignature = sent.signature;
  saveState();
  const closeNotify = await sendDegen(closeMessage(position)).catch(error => ({ok:false,error:String(error?.message||error)}));
  console.log('EMERGENCY_SOLD', position.symbol, sent.signature, 'notify', closeNotify.ok ? 'sent' : 'failed');
  return {position, signature: sent.signature, confirmed: sent.confirmed};
}

async function monitor() {
  const owner = wallet();
  for (const position of openPositions()) {
    const pair = bestPair(await tokenPairs(position.mint));
    const price = Number(pair?.priceUsd);
    if (!(price > 0)) {
      position.missingScans = Number(position.missingScans || 0) + 1;
      console.log(position.symbol, 'pair missing', position.missingScans);
      continue;
    }
    position.missingScans = 0;
    const pnlPct = ((price - position.entryPriceUsd) / position.entryPriceUsd) * 100;
    position.lastPriceUsd = price; position.lastPnlPct = Number(pnlPct.toFixed(2));
    position.peakPnlPct = Math.max(Number(position.peakPnlPct ?? pnlPct), Number(pnlPct.toFixed(2)));
    position.lastLiquidityUsd = Number(pair?.liquidity?.usd || 0);
    position.lastVolume1h = Number(pair?.volume?.h1 || 0);
    position.lastBuys5m = Number(pair?.txns?.m5?.buys || 0);
    position.lastSells5m = Number(pair?.txns?.m5?.sells || 0);
    position.lastUpdatedAt = new Date().toISOString();
    position.monitorCount = Number(position.monitorCount || 0) + 1;
    const age = (Date.now() - Date.parse(position.openedAt)) / 60000;
    const liquidityDrop = position.entryLiquidityUsd > 0 ? (1 - Number(position.lastLiquidityUsd) / position.entryLiquidityUsd) * 100 : 0;
    const weakNow = position.lastBuys5m < position.lastSells5m * 0.7;
    position.weakScans = weakNow ? Number(position.weakScans || 0) + 1 : 0;
    const breakEven = Number(position.peakPnlPct) >= 10 && pnlPct <= 0;
    const trailingArmed = Number(position.peakPnlPct) >= 15;
    const trailingStop = trailingArmed && pnlPct <= Math.max(3, Number(position.peakPnlPct) - 6);
    let reason = null;
    if (liquidityDrop >= 40) reason = 'LIQUIDITY_EXIT';
    else if (pnlPct <= -position.stopLossPct) reason = 'STOP_LOSS';
    else if (pnlPct >= position.takeProfitPct) reason = 'TAKE_PROFIT';
    else if (breakEven) reason = 'BREAK_EVEN';
    else if (trailingStop) reason = 'TRAILING_STOP';
    else if (position.weakScans >= 3 && pnlPct < -5) reason = 'MOMENTUM_EXIT';
    console.log(position.symbol, 'pnl%', position.lastPnlPct, 'peak%', position.peakPnlPct, 'liqDrop%', liquidityDrop.toFixed(1), 'age', Math.round(age), reason || 'hold');
    if (!reason) continue;
    const rawBalance = await tokenRawBalance(position.mint, owner.address);
    if (!rawBalance) { console.log('no token balance', position.symbol); continue; }
    const q = await quote({
      inputMint: position.mint, outputMint: 'So11111111111111111111111111111111111111112',
      amount: String(rawBalance), slippageBps: Math.max(300, Number(config.slippageBps || 150))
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
    const closeNotify = await sendDegen(closeMessage(position)).catch(error => ({ok:false,error:String(error?.message||error)}));
    console.log('notify close', closeNotify.ok ? 'sent' : 'failed ' + closeNotify.error);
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
  if (command === 'emergency-sell') {
    if (!process.argv.includes('--confirm')) throw new Error('CONFIRM_REQUIRED');
    const result = await emergencySell(String(process.argv[3] || '').trim());
    console.log(JSON.stringify({ok: true, id: result.position.id, symbol: result.position.symbol, signature: result.signature, confirmed: result.confirmed}));
    return;
  }
  if (command === 'monitor') { await monitor(); return; }
  if (command === 'run') {
    await buy();
    await monitor();
    return;
  }
  throw new Error('unknown command: ' + command);
}

main().catch(error => { console.error('DEGEN_ERROR', String(error?.message || error).slice(0, 240)); process.exitCode = 1; });
