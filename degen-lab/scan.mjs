#!/usr/bin/env node
// Read-only Degen research scan. No wallet, signing, orders or real money.
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {latestSolanaProfiles, latestSolanaBoosts, tokenPairs, rugReport, bestPair} from './lib/sources.mjs';
import {normalizeCandidate, scoreCandidate, simulateEntry} from './lib/score.mjs';

const LIMIT = Math.max(1, Math.min(30, Number(process.argv[2]) || 12));
const OUT = join(import.meta.dirname, 'out');
mkdirSync(OUT, {recursive: true});

async function mapLimit(items, limit, worker) {
  const results = [];
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor++;
      try { results[index] = await worker(items[index]); } catch (error) { results[index] = {error: String(error?.message || error)}; }
    }
  }
  await Promise.all(Array.from({length: Math.min(limit, items.length)}, run));
  return results;
}

const profiles = await latestSolanaProfiles(LIMIT * 2);
const boosts = await latestSolanaBoosts(LIMIT * 2);
const seen = new Set();
const seeds = [];
for (const profile of [...profiles, ...boosts]) {
  if (!profile?.tokenAddress || seen.has(profile.tokenAddress)) continue;
  seen.add(profile.tokenAddress);
  seeds.push({mint: profile.tokenAddress, profile});
  if (seeds.length >= LIMIT) break;
}

const rows = await mapLimit(seeds, 3, async ({mint, profile}) => {
  const [pairs, rug] = await Promise.all([tokenPairs(mint), rugReport(mint)]);
  const pair = bestPair(pairs);
  if (!pair) return {mint, error: 'no_pair'};
  const candidate = normalizeCandidate({mint, profile, pair, rug});
  const scores = scoreCandidate(candidate);
  const simulated = scores.paperEligible ? simulateEntry(candidate, 10) : null;
  return {candidate, scores, simulated};
});

const clean = rows.filter(row => row?.candidate);
clean.sort((a, b) => b.scores.degenScore - a.scores.degenScore);
const report = {generatedAt: new Date().toISOString(), mode: 'research/paper-only', count: clean.length, rows: clean};
const encoded=JSON.stringify(report, null, 2);
writeFileSync(join(OUT, `scan-${Date.now()}.json`), encoded);
writeFileSync(join(OUT, 'latest.json'), encoded);

console.log(`DEGEN LAB | ${report.generatedAt} | read-only | candidates ${clean.length}`);
console.log('score  safe  mom  age   liqUSD   LP%   top10  symbol        flags');
for (const row of clean) {
  const {candidate: c, scores: s} = row;
  const age = c.ageMinutes == null ? '?' : `${Math.round(c.ageMinutes)}m`;
  const lp = c.lpLockedPct == null ? '?' : `${Math.round(c.lpLockedPct)}%`;
  const top = `${Math.round(c.top10Pct)}%`;
  console.log(`${String(s.degenScore).padStart(5)}  ${String(s.safetyScore).padStart(4)}  ${String(s.momentumScore).padStart(3)}  ${age.padStart(5)} ${String(Math.round(c.liquidityUsd)).padStart(8)} ${lp.padStart(5)} ${top.padStart(6)}  ${String(c.symbol || '').slice(0, 12).padEnd(12)} ${s.autoEligible ? 'AUTO' : (s.paperEligible ? 'PAPER' : (s.gateReasons?.[0] || 'below threshold'))}`);
}
const eligible = clean.filter(row => row.scores.paperEligible);
const auto = clean.filter(row => row.scores.autoEligible);
console.log(`paper-eligible ${eligible.length}/${clean.length}; auto-eligible ${auto.length}`);
for (const row of eligible) console.log('paper buy', row.candidate.symbol, row.candidate.mint, 'at', row.candidate.priceUsd, row.scores.autoEligible ? 'AUTO' : 'PAPER');
