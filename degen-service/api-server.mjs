#!/usr/bin/env node
// Local API for the app Degen screen. Runs on 127.0.0.1:8792 behind Caddy.
import http from 'node:http';
import {spawnSync} from 'node:child_process';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {scanDegen} from './lib/scanner.mjs';
import {solUsdPrice} from './lib/jupiter.mjs';
import {readEnv} from './lib/custody.mjs';
import {tokenPairs, bestPair, rugReport} from '../degen-lab/lib/sources.mjs';
import {normalizeCandidate, scoreCandidate} from '../degen-lab/lib/score.mjs';

const ROOT = import.meta.dirname;
const CONFIG = join(ROOT, 'config.json');
const STATE = join(ROOT, 'state.json');
const PORT = Number(process.env.DEGEN_API_PORT || 8792);
const REWARDS = process.env.REWARDS_API_URL || 'http://127.0.0.1:8791';
const REWARDS_ENV = process.env.REWARDS_ENV || '/etc/jamddmaj-rewards/rewards.env';
const REWARDS_PROXY_SECRET = readEnv(REWARDS_ENV).REWARDS_PROXY_SECRET || '';
const ALLOWED = new Set(['https://www.jamddmaj.com', 'https://localhost', 'capacitor://localhost', 'http://localhost', 'http://127.0.0.1:52585']);

function readJson(path, fallback) { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return fallback; } }
function config() { return readJson(CONFIG, {}); }
function state() { return readJson(STATE, {positions: []}); }

function cors(request) {
  const origin = String(request.headers.origin || '');
  return {
    'Access-Control-Allow-Origin': ALLOWED.has(origin) ? origin : 'https://www.jamddmaj.com',
    'Access-Control-Allow-Headers': 'authorization,content-type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Vary': 'Origin'
  };
}
function send(request, response, status, body) {
  response.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(request)});
  response.end(JSON.stringify(body));
}
async function body(request) {
  let raw = '';
  for await (const chunk of request) { raw += chunk; if (raw.length > 12000) throw new Error('body too large'); }
  return raw ? JSON.parse(raw) : {};
}
async function auth(request) {
  const header = String(request.headers.authorization || '');
  if (!header.startsWith('Bearer ')) return null;
  const response = await fetch(REWARDS + '/api/me', {headers: {Authorization: header, Accept: 'application/json', 'x-rewards-proxy-secret': REWARDS_PROXY_SECRET}, signal: AbortSignal.timeout(8000)});
  if (!response.ok) return null;
  const data = await response.json().catch(() => null);
  return data?.user || data?.me || null;
}
function mask(email) { const [name, domain] = String(email || '').split('@'); return name ? name.slice(0, 2) + '***@' + domain : ''; }
let priceCache = {at: 0, value: 0};
async function balances() {
  const address = 'Du6VvqfZTdgRxRUACq4npBmhpfeQLYPrBkVGURiGFEQq';
  const rpc = 'https://api.mainnet-beta.solana.com';
  const call = async body => {
    const r = await fetch(rpc, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body), signal: AbortSignal.timeout(12000)});
    return r.json();
  };
  const sol = await call({jsonrpc: '2.0', id: 1, method: 'getBalance', params: [address]});
  const usdc = await call({jsonrpc: '2.0', id: 2, method: 'getTokenAccountsByOwner', params: [address, {mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'}, {encoding: 'jsonParsed'}]});
  const solBalance = Number(sol?.result?.value || 0) / 1e9;
  const usdcBalance = (usdc?.result?.value || []).reduce((n, item) => n + Number(item?.account?.data?.parsed?.info?.tokenAmount?.uiAmount || 0), 0);
  if (Date.now() - priceCache.at > 60000) {
    try { priceCache = {at: Date.now(), value: await solUsdPrice()}; } catch {}
  }
  const solPriceUsd = Number(priceCache.value || 0);
  return {
    address,
    sol: solBalance,
    usdc: usdcBalance,
    solPriceUsd,
    totalUsdc: usdcBalance + solBalance * solPriceUsd
  };
}

const server = http.createServer(async (request, response) => {
  if (request.method === 'OPTIONS') { response.writeHead(204, cors(request)); response.end(); return; }
  const url = new URL(request.url, 'http://localhost');
  try {
    if (url.pathname === '/status' && request.method === 'GET') {
      const cfg = config(), st = state();
      return send(request, response, 200, {
        ok: true,
        config: {mode: cfg.mode, enabled: cfg.enabled, amountUsd: cfg.amountUsd, takeProfitPct: cfg.takeProfitPct, stopLossPct: cfg.stopLossPct, maxOpen: cfg.maxOpen || 1, maxDailyUsd: cfg.maxDailyUsd, unlimitedDaily: cfg.unlimitedDaily === true, email: mask(cfg.email)},
        positions: st.positions || [],
        balances: await balances().catch(() => null)
      });
    }
    if (url.pathname === '/token' && request.method === 'GET') {
      const mint = String(url.searchParams.get('mint') || '').trim();
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) return send(request, response, 400, {ok: false, error: 'invalid_mint'});
      const [pairs, rug] = await Promise.all([tokenPairs(mint), rugReport(mint)]);
      const pair = bestPair(pairs);
      if (!pair) return send(request, response, 404, {ok: false, error: 'pair_not_found'});
      const candidate = normalizeCandidate({mint, profile: {}, pair, rug});
      const scores = scoreCandidate(candidate);
      return send(request, response, 200, {ok: true, token: {
        symbol: candidate.symbol, name: candidate.name, mint: candidate.mint, pairAddress: candidate.pairAddress,
        dex: candidate.dex, priceUsd: candidate.priceUsd, marketCap: candidate.marketCap, fdv: candidate.fdv,
        liquidityUsd: candidate.liquidityUsd, volume1h: candidate.volume1h, change1h: candidate.change1h,
        ageMinutes: candidate.ageMinutes, lpLockedPct: candidate.lpLockedPct, top10Pct: candidate.top10Pct,
        socials: candidate.socials, websites: candidate.websites, profileLinks: candidate.profileLinks,
        safety: scores.safetyScore, momentum: scores.momentumScore, score: scores.degenScore,
        eligible: scores.autoEligible, reason: scores.autoEligible ? 'AUTO' : (scores.gateReasons?.[0] || 'filtered')
      }});
    }
    if (url.pathname === '/candidates' && request.method === 'GET') {
      const rows = await scanDegen(10);
      return send(request, response, 200, {ok: true, candidates: rows.map(row => ({
        symbol: row.candidate.symbol, name: row.candidate.name, mint: row.candidate.mint, pairAddress: row.candidate.pairAddress, dex: row.candidate.dex, priceUsd: row.candidate.priceUsd, marketCap: row.candidate.marketCap, fdv: row.candidate.fdv, volume1h: row.candidate.volume1h, change1h: row.candidate.change1h, ageMinutes: row.candidate.ageMinutes, socials: row.candidate.socials, websites: row.candidate.websites, profileLinks: row.candidate.profileLinks, safety: row.scores.safetyScore,
        momentum: row.scores.momentumScore, score: row.scores.degenScore, eligible: row.scores.autoEligible,
        liquidityUsd: row.candidate.liquidityUsd, lpLockedPct: row.candidate.lpLockedPct,
        top10Pct: row.candidate.top10Pct, reason: row.scores.autoEligible ? 'AUTO' : (row.scores.gateReasons?.[0] || 'filtered')
      }))});
    }
    const sellMatch = url.pathname.match(/^\/positions\/([a-f0-9-]{36})\/sell$/);
    if (sellMatch && request.method === 'POST') {
      const user = await auth(request);
      if (!user) return send(request, response, 401, {ok: false, error: 'login_required'});
      if (String(user.email || '').toLowerCase() !== String(config().email || '').toLowerCase()) return send(request, response, 403, {ok: false, error: 'owner_only'});
      const result = spawnSync(process.execPath, [join(ROOT, 'main.mjs'), 'emergency-sell', sellMatch[1], '--confirm'], {cwd: ROOT, encoding: 'utf8', timeout: 120000});
      const output = String(result.stdout || '').trim();
      const line = output.split(/\r?\n/).reverse().find(value => value.startsWith('{'));
      if (result.status !== 0) {
        const stderr = String(result.stderr || '');
        const errorLine = /DEGEN_ERROR\s+([^\r\n]+)/.exec(stderr)?.[1] || line || stderr.trim().split(/\r?\n/).find(value => value && !value.includes('ExperimentalWarning') && !value.includes('trace-warnings')) || 'emergency_sell_failed';
        const message = String(errorLine).slice(0, 240);
        return send(request, response, /NOT_FOUND/.test(message) ? 404 : 500, {ok: false, error: message});
      }
      return send(request, response, 200, line ? JSON.parse(line) : {ok: true});
    }
    if (url.pathname === '/config' && request.method === 'POST') {
      const user = await auth(request);
      if (!user) return send(request, response, 401, {ok: false, error: 'login_required'});
      const cfg = config();
      if (String(user.email || '').toLowerCase() !== String(cfg.email || '').toLowerCase()) return send(request, response, 403, {ok: false, error: 'owner_only'});
      const input = await body(request);
      const amountUsd = Number(input.amountUsd);
      const takeProfitPct = Number(input.takeProfitPct);
      const stopLossPct = Number(input.stopLossPct);
      const unlimitedDaily = input.unlimitedDaily === true;
      const maxDailyUsd = unlimitedDaily ? Number(cfg.maxDailyUsd || input.maxDailyUsd || 0) : Number(input.maxDailyUsd);
      const maxOpen = Number(input.maxOpen ?? 1);
      if (!Number.isInteger(maxOpen) || maxOpen < 1 || maxOpen > 10) return send(request, response, 400, {ok: false, error: 'invalid_max_open'});
      if (!(amountUsd >= 0.5 && amountUsd <= 100) || !(takeProfitPct >= 1 && takeProfitPct <= 500) || !(stopLossPct >= 1 && stopLossPct <= 90) || (!unlimitedDaily && !(maxDailyUsd >= amountUsd && maxDailyUsd <= 500))) {
        return send(request, response, 400, {ok: false, error: 'invalid_config'});
      }
      const enabled = input.enabled === true;
      const mode = enabled ? 'live' : 'dry-run';
      const next = {...cfg, amountUsd, takeProfitPct, stopLossPct, maxDailyUsd, maxOpen, unlimitedDaily, enabled, mode};
      writeFileSync(CONFIG, JSON.stringify(next, null, 2));
      return send(request, response, 200, {ok: true, config: {amountUsd, takeProfitPct, stopLossPct, maxDailyUsd, maxOpen, unlimitedDaily, enabled, mode}});
    }
    return send(request, response, 404, {ok: false, error: 'not_found'});
  } catch (error) {
    return send(request, response, 500, {ok: false, error: String(error?.message || error).slice(0, 160)});
  }
});
server.listen(PORT, '127.0.0.1', () => console.log('degen-api listening', PORT));
