#!/usr/bin/env node
// Paper-only position tracker. No wallet, keys, signing, orders or real money.
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tokenPairs, bestPair} from './lib/sources.mjs';

const ROOT = import.meta.dirname;
const OUT = join(ROOT, 'out');
const STATE = join(ROOT, 'paper-state.json');
mkdirSync(OUT, {recursive: true});
const latestPath = join(OUT, 'latest.json');
if (!existsSync(latestPath)) {
  console.error('No scan found. Run: node degen-lab/scan.mjs 12');
  process.exit(1);
}
const scan = JSON.parse(readFileSync(latestPath, 'utf8'));
const config = JSON.parse(readFileSync(join(ROOT, 'config.json'), 'utf8'));
let state = {mode: 'paper-only', createdAt: new Date().toISOString(), positions: []};
if (existsSync(STATE)) state = JSON.parse(readFileSync(STATE, 'utf8'));
state.mode = 'paper-only';

const now = Date.now();
const open = position => position.status === 'OPEN';
const priceOf = async mint => {
  const pair = bestPair(await tokenPairs(mint));
  return Number(pair?.priceUsd) || 0;
};

// Open one paper position per eligible token, never duplicate an open mint.
for (const row of scan.rows || []) {
  if (!row?.scores?.paperEligible || !row?.candidate) continue;
  if (state.positions.filter(open).length >= Number(config.maxOpenPositions || 3)) break;
  const c = row.candidate;
  if (state.positions.some(p => p.mint === c.mint)) continue;
  state.positions.push({
    mint: c.mint, symbol: c.symbol, entryPriceUsd: c.priceUsd,
    usd: Number(config.amountUsd || 10), tokens: (Number(config.amountUsd || 10) / c.priceUsd) * 0.98, feeUsd: Number(config.amountUsd || 10) * 0.005,
    openedAt: new Date().toISOString(), takeProfitPct: Number(config.takeProfitPct || 40), stopLossPct: Number(config.stopLossPct || 25),
    maxHoldMinutes: Number(config.maxHoldMinutes || 30), status: 'OPEN', autoEligible: row.scores.autoEligible === true, score: row.scores
  });
}

// Mark-to-market and close on TP, SL or timeout. This only writes local JSON.
for (const position of state.positions.filter(open)) {
  const price = await priceOf(position.mint);
  if (!(price > 0)) continue;
  const pnlPct = ((price - position.entryPriceUsd) / position.entryPriceUsd) * 100;
  position.lastPriceUsd = price;
  position.lastPnlPct = Number(pnlPct.toFixed(2));
  const ageMinutes = (Date.now() - Date.parse(position.openedAt)) / 60000;
  let reason = null;
  if (pnlPct >= position.takeProfitPct) reason = 'TAKE_PROFIT';
  else if (pnlPct <= -position.stopLossPct) reason = 'STOP_LOSS';
  else if (ageMinutes >= position.maxHoldMinutes) reason = 'TIME_EXIT';
  if (reason) {
    position.status = 'CLOSED';
    position.closeReason = reason;
    position.closedAt = new Date().toISOString();
    position.exitPriceUsd = price;
    position.pnlUsd = Number((position.tokens * price - position.usd - position.feeUsd).toFixed(2));
  }
}

state.updatedAt = new Date().toISOString();
writeFileSync(STATE, JSON.stringify(state, null, 2));
const opens = state.positions.filter(open);
const closed = state.positions.filter(p => !open(p));
const wins = closed.filter(p => p.pnlUsd > 0).length;
console.log(`DEGEN PAPER | open ${opens.length} | closed ${closed.length} | wins ${wins}`);
for (const p of state.positions.slice(-12)) {
  console.log(`${p.status.padEnd(6)} ${String(p.symbol).padEnd(12)} entry ${p.entryPriceUsd} last ${p.lastPriceUsd ?? '-'} pnl% ${p.lastPnlPct ?? '-'} ${p.closeReason || ''}`);
}
