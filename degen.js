import {openTradeShareDialog} from './lib/trade-share-dialog.js';

const API = 'https://157-230-54-133.sslip.io/degen-api';
const REWARDS_BASE = /(^|\.)jamddmaj\.com$/i.test(location.hostname) ? '' : 'https://www.jamddmaj.com';
const $ = id => document.getElementById(id);
const token = () => localStorage.getItem('rewardsToken') || '';
const fmt = value => Number(value || 0).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
const money = value => Number(value || 0).toLocaleString('en-US', {maximumFractionDigits: 2});
let candidates = [];
let closeShare = null;
let authStarted = false;
const sharedMint = new URLSearchParams(location.search).get('token') || '';
let sharedOpened = false;

async function openSharedToken() {
  if (!sharedMint || sharedOpened) return;
  sharedOpened = true;
  let item = candidates.find(candidate => candidate.mint === sharedMint);
  if (!item) {
    try { item = (await get('/token?mint=' + encodeURIComponent(sharedMint))).token; } catch { return; }
  }
  if (item) showToken(item);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));
}
function authHeaders(json = false) {
  return {Accept: 'application/json', ...(token() ? {Authorization: `Bearer ${token()}`} : {}), ...(json ? {'Content-Type': 'application/json'} : {})};
}
async function get(path, options = {}) {
  const response = await fetch(API + path, {cache: 'no-store', ...options, signal: AbortSignal.timeout(30000)});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
  return data;
}
function external(url) {
  return /^https?:\/\//i.test(String(url || '')) ? String(url) : '';
}

function setAuthState(loggedIn, message = '') {
  const box = $('degenAuth'), save = $('degenSave'), note = $('degenSaveNote');
  if (box) box.hidden = loggedIn;
  if (save) save.disabled = !loggedIn;
  if (note && message) note.textContent = message;
}

async function restoreNativeSession() {
  try {
    if (!window.Capacitor?.isNativePlatform?.()) return false;
    const plugin = window.Capacitor.Plugins?.AccountSession;
    if (!plugin?.restore) return false;
    const result = await plugin.restore();
    const value = String(result?.token || '');
    if (/^[a-f0-9]{64}$/.test(value)) {
      localStorage.setItem('rewardsToken', value);
      setAuthState(true);
      return true;
    }
  } catch {}
  return false;
}

async function startGoogleAuth() {
  if (authStarted) return;
  authStarted = true;
  const box = $('degenAuth');
  const host = $('degenGoogleButton');
  if (token()) { setAuthState(true); return; }
  if (await restoreNativeSession()) return;
  if (window.Capacitor?.isNativePlatform?.()) {
    setAuthState(false);
    host.innerHTML = '<p class="degen-auth-copy">Sign in from Account in the app, then return here. The app reuses that secure session.</p>';
    return;
  }
  setAuthState(false);
  try {
    const configResponse = await fetch(REWARDS_BASE + '/api/rewards?path=/api/config', {cache: 'no-store'});
    const config = await configResponse.json();
    if (!config.googleEnabled || !config.googleClientId) throw new Error('Google sign-in is not configured.');
    const load = () => new Promise((resolve, reject) => {
      if (window.google?.accounts?.id) return resolve();
      const existing = document.querySelector('script[data-degen-google]');
      if (existing) { existing.addEventListener('load', resolve, {once: true}); existing.addEventListener('error', reject, {once: true}); return; }
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client'; script.async = true; script.defer = true; script.dataset.degenGoogle = '1';
      script.onload = resolve; script.onerror = reject; document.head.append(script);
    });
    await load();
    window.google.accounts.id.initialize({
      client_id: config.googleClientId,
      callback: async response => {
        try {
          const result = await fetch(REWARDS_BASE + '/api/rewards?path=/api/auth/google', {
            method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({credential: response.credential})
          });
          const data = await result.json().catch(() => ({}));
          if (!result.ok || !data.token) throw new Error(data.error || 'Google sign-in failed.');
          localStorage.setItem('rewardsToken', data.token);
          setAuthState(true, 'Signed in. You can save settings now.');
        } catch (error) { $('degenSaveNote').textContent = String(error.message || error); }
      }
    });
    host.innerHTML = '';
    window.google.accounts.id.renderButton(host, {theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', width: 260});
  } catch (error) {
    if (host) host.innerHTML = '<a class="degen-auth-link" href="https://www.jamddmaj.com/rewards.html" target="_blank" rel="noopener">Sign in with Google via Rewards</a>';
    if (box) box.hidden = false;
    if ($('degenSaveNote')) $('degenSaveNote').textContent = String(error.message || error);
  }
}

async function sellEmergency(id, button) {
  if (!token()) { $('degenSaveNote').textContent = 'Sign in with Google to sell this position.'; return; }
  if (!window.confirm('Emergency sell this entire position at market price? This cannot be undone.')) return;
  const original = button.textContent;
  button.disabled = true;
  button.textContent = 'Selling…';
  try {
    const response = await fetch(API + '/positions/' + encodeURIComponent(id) + '/sell', {
      method: 'POST', headers: authHeaders(true), body: '{}', signal: AbortSignal.timeout(120000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok !== true) throw new Error(data.error || 'Emergency sell failed.');
    button.textContent = 'Sold';
    $('degenSaveNote').textContent = 'Emergency sell sent: ' + (data.signature || 'confirmed');
    await loadStatus();
  } catch (error) {
    button.disabled = false;
    button.textContent = original;
    $('degenSaveNote').textContent = String(error.message || error);
  }
}

function syncUnlimited() {
  const unlimited = $('degenUnlimited')?.checked === true;
  const daily = $('degenDaily');
  if (daily) daily.disabled = unlimited;
  if ($('degenUnlimited')) $('degenUnlimited').closest('.degen-check')?.classList.toggle('active', unlimited);
}

function renderStatus(data) {
  const cfg = data.config || {};
  $('degenStatus').textContent = data.ok ? (cfg.enabled ? 'Live' : 'Paused') : 'Offline';
  $('degenMode').textContent = cfg.mode === 'live' ? 'LIVE' : 'DRY RUN';
  $('degenMode').style.color = cfg.mode === 'live' ? '#5eead4' : '#f4c76b';
  $('degenAddress').textContent = data.balances?.address || '—';
  $('degenSol').textContent = data.balances ? fmt(data.balances.sol) : '—';
  $('degenUsdc').textContent = data.balances ? money(data.balances.usdc) : '—';
  $('degenTotal').textContent = data.balances?.totalUsdc != null ? '$' + money(data.balances.totalUsdc) : '—';
  if (!$('degenForm').dataset.loaded) {
    $('degenAmount').value = cfg.amountUsd ?? 1;
    $('degenTp').value = cfg.takeProfitPct ?? 40;
    $('degenSl').value = cfg.stopLossPct ?? 25;
    $('degenDaily').value = cfg.maxDailyUsd ?? 2;
    $('degenMaxOpen').value = cfg.maxOpen ?? 1;
    $('degenUnlimited').checked = cfg.unlimitedDaily === true;
    $('degenEnabled').checked = cfg.enabled === true;
    syncUnlimited();
    $('degenForm').dataset.loaded = '1';
  }
  const positions = Array.isArray(data.positions) ? data.positions : [];
  $('degenCount').textContent = String(positions.length);
  const host = $('degenPositions');
  if (!positions.length) { host.innerHTML = '<p class="degen-empty">No automatic trades yet.</p>'; return; }
  host.innerHTML = positions.slice().reverse().map((position, index) => {
    const pnl = position.pnlPct ?? position.lastPnlPct;
    const cls = Number(pnl) >= 0 ? 'positive' : 'negative';
    const open = position.status === 'OPEN';
    return `<div class="degen-row degen-click" data-position="${index}" role="button" tabindex="0"><div><strong>${escapeHtml(position.symbol || '—')}</strong><small>${escapeHtml(position.status || '')} · entry $${Number(position.entryPriceUsd || 0).toPrecision(5)} · ${escapeHtml(position.closeReason || 'monitoring')}</small></div><div class="degen-position-actions"><div class="degen-pnl ${cls}">${Number.isFinite(Number(pnl)) ? (Number(pnl) >= 0 ? '+' : '') + Number(pnl).toFixed(2) + '%' : '—'}</div>${open ? `<button class="degen-emergency" type="button" data-sell-id="${escapeHtml(position.id)}">Emergency sell</button>` : ''}</div></div>`;
  }).join('');
  host.querySelectorAll('[data-position]').forEach(row => {
    row.addEventListener('click', () => {
      const position = positions.slice().reverse()[Number(row.dataset.position)];
      showToken({...position, position: true});
    });
  });
  host.querySelectorAll('[data-sell-id]').forEach(button => button.addEventListener('click', async event => {
    event.stopPropagation();
    await sellEmergency(button.dataset.sellId, button);
  }));
}

function linksFor(item) {
  const links = [...(item.socials || []), ...(item.websites || []), ...(item.profileLinks || [])]
    .map(link => ({label: String(link.type || link.label || 'Link'), url: external(link.url)}))
    .filter(link => link.url);
  const seen = new Set();
  return links.filter(link => !seen.has(link.url) && seen.add(link.url));
}

async function shareToken(item) {
  if (!item.position) {
    const url = 'https://www.jamddmaj.com/degen.html?token=' + encodeURIComponent(item.mint || '');
    const title = (item.symbol || 'Token') + ' - JamdDmaj Degen';
    const text = title + (item.marketCap ? ' - MC $' + money(item.marketCap) : '');
    try {
      if (navigator.share) { await navigator.share({title, text, url}); return; }
      await navigator.clipboard.writeText(text + ' ' + url);
      const button = $('degenShare');
      if (button) button.textContent = 'Copied';
    } catch {}
    return;
  }
  const pnlPct = Number(item.pnlPct ?? item.lastPnlPct ?? 0);
  const usd = Number(item.usd || 0);
  const asset = String(item.symbol || 'TOKEN').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'TOKEN';
  const language = String(navigator.language || '').toLowerCase().startsWith('es') ? 'es' : 'en';
  closeShare?.();
  closeShare = openTradeShareDialog({
    doc: document,
    language,
    item: {
      kind: 'SNIPER_TRADE',
      asset,
      side: 'LONG',
      closedAt: Date.parse(item.closedAt || item.openedAt || Date.now()),
      entryPrice: Number(item.entryPriceUsd || 0),
      exitPrice: Number(item.lastPriceUsd || item.exitPriceUsd || item.entryPriceUsd || 0),
      performance: {
        resultUsdcUnits: String(Math.round(usd * pnlPct / 100 * 1e6)),
        returnBps: Math.round(pnlPct * 100),
        basisUsdcUnits: String(Math.round(usd * 1e6))
      },
      details: [
        'DEGEN AUTO - ' + String(item.status || 'TRADE'),
        item.closeReason ? 'Reason: ' + item.closeReason : 'Monitoring',
        'Amount: $' + usd.toFixed(2),
        'Address: ' + String(item.mint || '')
      ]
    },
    sourceButton: $('degenShare'),
    isCurrent: () => true,
    initialOptions: {amount: true, percentage: true, margin: true, date: true, theme: 'dark', shape: 'wide'},
    onClose: () => { closeShare = null; }
  });
}

function showToken(item) {
  const links = linksFor(item);
  const chart = external(`https://dexscreener.com/solana/${item.pairAddress || item.mint}`);
  const body = $('degenModalBody');
  body.innerHTML = `<p class="degen-kicker">${item.position ? 'POSITION' : 'TOKEN DETAIL'}</p><h2 id="degenModalTitle">${escapeHtml(item.symbol || item.name || 'Token')}</h2>
    <p class="degen-modal-sub">${escapeHtml(item.name || '')}</p>
    <div class="degen-detail-grid">
      <div><span>Address</span><b class="mono">${escapeHtml(item.mint || '—')}</b></div>
      <div><span>Market cap</span><b>${item.marketCap ? '$' + money(item.marketCap) : '—'}</b></div>
      <div><span>FDV</span><b>${item.fdv ? '$' + money(item.fdv) : '—'}</b></div>
      <div><span>Liquidity</span><b>${item.liquidityUsd ? '$' + money(item.liquidityUsd) : '—'}</b></div>
      <div><span>Price</span><b>${item.priceUsd ? '$' + Number(item.priceUsd).toPrecision(5) : '—'}</b></div>
      <div><span>Age</span><b>${item.ageMinutes != null ? Math.round(item.ageMinutes) + 'm' : '—'}</b></div>
      <div><span>LP locked</span><b>${item.lpLockedPct != null ? Math.round(item.lpLockedPct) + '%' : '—'}</b></div>
      <div><span>Top-10</span><b>${item.top10Pct != null ? Math.round(item.top10Pct) + '%' : '—'}</b></div>
    </div>
    ${item.position ? `<p class="degen-modal-line">Entry $${Number(item.entryPriceUsd || 0).toPrecision(6)} · ${escapeHtml(item.status || '')} · PnL ${Number(item.pnlPct ?? item.lastPnlPct ?? 0).toFixed(2)}% · Peak ${Number(item.peakPnlPct ?? 0).toFixed(2)}%</p><p class="degen-modal-line">Liquidity now $${money(item.lastLiquidityUsd)} · 5m buys ${item.lastBuys5m ?? '—'} / sells ${item.lastSells5m ?? '—'} · Volume 1h $${money(item.lastVolume1h)}</p>` : ''}
    <div class="degen-modal-actions"><button class="degen-ghost" id="degenCopy" type="button">Copy address</button><button class="degen-ghost" id="degenShare" type="button">Share</button>${chart ? `<a class="degen-ghost" href="${escapeHtml(chart)}" target="_blank" rel="noopener">Open chart</a>` : ''}</div>
    ${links.length ? `<div class="degen-links">${links.map(link => `<a href="${escapeHtml(link.url)}" target="_blank" rel="noopener">${escapeHtml(link.label)}</a>`).join('')}</div>` : '<p class="degen-empty">No social links reported.</p>'}
    ${item.buySignature ? `<p class="degen-tx">Buy tx: ${escapeHtml(item.buySignature)}</p>` : ''}
    ${item.sellSignature ? `<p class="degen-tx">Sell tx: ${escapeHtml(item.sellSignature)}</p>` : ''}`;
  $('degenModal').hidden = false;
  $('degenCopy')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(item.mint || ''); $('degenCopy').textContent = 'Copied'; } catch {} });
  $('degenShare')?.addEventListener('click', () => shareToken(item));
}

$('degenModalClose').addEventListener('click', () => { $('degenModal').hidden = true; });
$('degenModal').addEventListener('click', event => { if (event.target === $('degenModal')) $('degenModal').hidden = true; });

async function loadStatus() {
  try { renderStatus(await get('/status')); }
  catch (error) { $('degenStatus').textContent = 'Offline'; $('degenSaveNote').textContent = String(error.message || error); }
}

async function loadCandidates() {
  const host = $('degenCandidates');
  try {
    const data = await get('/candidates');
    candidates = Array.isArray(data.candidates) ? data.candidates : [];
    if (!candidates.length) { host.innerHTML = '<p class="degen-empty">No candidates right now.</p>'; void openSharedToken(); return; }
    host.innerHTML = candidates.map((row, index) => `<button class="degen-row degen-click" type="button" data-candidate="${index}"><div><strong>${escapeHtml(row.symbol)}</strong><small>MC $${money(row.marketCap)} · Safety ${row.safety}/100 · Momentum ${row.momentum}/100 · LP ${row.lpLockedPct == null ? '?' : Math.round(row.lpLockedPct)}% · Top10 ${Math.round(row.top10Pct)}%</small></div><div class="degen-pnl ${row.eligible ? 'positive' : 'negative'}">${row.eligible ? 'AUTO' : escapeHtml(row.reason)}</div></button>`).join('');
    host.querySelectorAll('[data-candidate]').forEach(button => button.addEventListener('click', () => showToken(candidates[Number(button.dataset.candidate)])));
    void openSharedToken();
  } catch (error) {
    host.innerHTML = `<p class="degen-empty">${escapeHtml(error.message || 'Could not load candidates')}</p>`;
  }
}

$('degenUnlimited')?.addEventListener('change', () => { syncUnlimited(); if ($('degenUnlimited').checked) $('degenSaveNote').textContent = 'No daily cap: Degen may spend the entire SOL balance today.'; });

$('degenForm').addEventListener('submit', async event => {
  event.preventDefault();
  const note = $('degenSaveNote');
  if (!token()) { note.textContent = 'Sign in with Google above to save settings.'; void startGoogleAuth(); return; }
  const enabled = $('degenEnabled').checked;
  const unlimitedDaily = $('degenUnlimited').checked;
  if (enabled && !window.confirm('Enable real automatic buys with the custodial wallet? New tokens can lose 100%.')) return;
  if (unlimitedDaily && !window.confirm('Remove the daily spending cap? Degen may spend your entire SOL balance today. Continue?')) return;
  const button = $('degenSave');
  button.disabled = true; note.textContent = 'Saving…';
  try {
    await get('/config', {
      method: 'POST', headers: authHeaders(true),
      body: JSON.stringify({
        amountUsd: Number($('degenAmount').value), takeProfitPct: Number($('degenTp').value),
        stopLossPct: Number($('degenSl').value), maxDailyUsd: Number($('degenDaily').value),
        maxOpen: Number($('degenMaxOpen').value), unlimitedDaily, enabled
      })
    });
    note.textContent = enabled ? 'Automatic execution enabled.' : 'Automatic execution paused.';
    $('degenForm').dataset.loaded = '';
    await loadStatus();
  } catch (error) {
    note.textContent = String(error.message || error);
    if (/login_required|401|unauthor/i.test(String(error.message || ''))) { try { localStorage.removeItem('rewardsToken'); } catch {} setAuthState(false); authStarted = false; void startGoogleAuth(); }
  }
  finally { button.disabled = !token(); }
});

$('degenRefresh').addEventListener('click', () => { void loadCandidates(); });
void startGoogleAuth();
void loadStatus();
void loadCandidates();
window.addEventListener('focus', () => { if (token() && $('degenAuth')?.hidden === false) { setAuthState(true); } });
setInterval(() => { void loadStatus(); }, 20000);
setInterval(() => { void loadCandidates(); }, 60000);
