import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeCandidate, scoreCandidate, simulateEntry} from './lib/score.mjs';

const now = Date.now();
function candidate(overrides = {}) {
  const pair = {
    pairAddress: 'pair', dexId: 'pumpfun', priceUsd: '0.001', fdv: 100000, marketCap: 100000,
    liquidity: {usd: 50000}, volume: {m5: 12000, h1: 40000},
    txns: {m5: {buys: 40, sells: 20}, h1: {buys: 180, sells: 90}},
    priceChange: {m5: 12, h1: 40}, pairCreatedAt: now - 20 * 60000,
    baseToken: {symbol: 'GOOD', name: 'Good token'}, quoteToken: {symbol: 'SOL'},
    info: {socials: [{type: 'twitter', url: 'https://x.com/good'}], websites: [{url: 'https://good.xyz'}]}
  };
  const report = {
    token: {mintAuthority: null, freezeAuthority: null, supply: '1000000000'},
    risks: [], topHolders: [{pct: 5}, {pct: 4}, {pct: 3}], creatorBalance: 0
  };
  const base = normalizeCandidate({mint: 'mint', profile: {}, pair, rug: {summary: {lpLockedPct: 100, score_normalised: 2}, report}});
  return {...base, ...overrides};
}

test('clean locked token can qualify; weak token cannot', () => {
  const good = scoreCandidate(candidate());
  assert.equal(good.eligible, true);
  assert.ok(good.safetyScore >= 90);
  const bad = scoreCandidate(candidate({mintAuthority: 'authority', lpLockedPct: 10, top10Pct: 70, liquidityUsd: 1000, risks: [{name: 'Honeypot', level: 'danger'}]}));
  assert.equal(bad.eligible, false);
  assert.ok(bad.safetyScore < 40);
  assert.ok(bad.reasons.length >= 3);
});

test('paper entry accounts for slippage and fee without creating a real order', () => {
  const entry = simulateEntry(candidate(), 10);
  assert.equal(entry.usd, 10);
  assert.ok(entry.tokens < 10 / 0.001);
  assert.equal(entry.feeUsd, 0.05);
  assert.equal(entry.status, 'OPEN');
  assert.equal(entry.mint, 'mint');
});
