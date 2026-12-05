const API = 'https://157-230-54-133.sslip.io/degen-api';
const $ = id => document.getElementById(id);
const token = () => localStorage.getItem('rewardsToken') || '';
const fmt = value => Number(value || 0).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
const money = value => Number(value || 0).toLocaleString('en-US', {maximumFractionDigits: 2});

function authHeaders(json = false) {
  return {
    Accept: 'application/json',
    ...(token() ? {Authorization: `Bearer ${token()}`} : {}),
    ...(json ? {'Content-Type': 'application/json'} : {})
  };
}

async function get(path, options = {}) {
  const response = await fetch(API + path, {cache: 'no-store', ...options, signal: AbortSignal.timeout(30000)});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
  return data;
}

function renderStatus(data) {
  const cfg = data.config || {};
  $('degenStatus').textContent = data.ok ? (cfg.enabled ? 'Live' : 'Paused') : 'Offline';
  $('degenMode').textContent = cfg.mode === 'live' ? 'LIVE' : 'DRY RUN';
  $('degenMode').style.color = cfg.mode === 'live' ? '#5eead4' : '#f4c76b';
  $('degenAddress').textContent = data.balances?.address || '—';
  $('degenSol').textContent = data.balances ? fmt(data.balances.sol) : '—';
  $('degenUsdc').textContent = data.balances ? money(data.balances.usdc) : '—';
  if (!$('degenForm').dataset.loaded) {
    $('degenAmount').value = cfg.amountUsd ?? 1;
    $('degenTp').value = cfg.takeProfitPct ?? 40;
    $('degenSl').value = cfg.stopLossPct ?? 25;
    $('degenDaily').value = cfg.maxDailyUsd ?? 2;
    $('degenEnabled').checked = cfg.enabled === true;
    $('degenForm').dataset.loaded = '1';
  }
  const positions = Array.isArray(data.positions) ? data.positions : [];
  $('degenCount').textContent = String(positions.length);
  const host = $('degenPositions');
  if (!positions.length) {
    host.innerHTML = '<p class="degen-empty">No automatic trades yet.</p>';
    return;
  }
  host.innerHTML = positions.slice().reverse().map(position => {
    const pnl = position.pnlPct ?? position.lastPnlPct;
    const cls = Number(pnl) >= 0 ? 'positive' : 'negative';
    return `<div class="degen-row"><div><strong>${escapeHtml(position.symbol || '—')}</strong><small>${escapeHtml(position.status || '')} · entry $${Number(position.entryPriceUsd || 0).toPrecision(5)} · ${escapeHtml(position.closeReason || 'monitoring')}</small></div><div class="degen-pnl ${cls}">${Number.isFinite(Number(pnl)) ? (Number(pnl) >= 0 ? '+' : '') + Number(pnl).toFixed(2) + '%' : '—'}</div></div>`;
  }).join('');
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[character]));
}

async function loadStatus() {
  try { renderStatus(await get('/status')); }
  catch (error) { $('degenStatus').textContent = 'Offline'; $('degenSaveNote').textContent = String(error.message || error); }
}

async function loadCandidates() {
  const host = $('degenCandidates');
  try {
    const data = await get('/candidates');
    const rows = Array.isArray(data.candidates) ? data.candidates : [];
    if (!rows.length) { host.innerHTML = '<p class="degen-empty">No candidates right now.</p>'; return; }
    host.innerHTML = rows.map(row => `<div class="degen-row"><div><strong>${escapeHtml(row.symbol)}</strong><small>Safety ${row.safety}/100 · Momentum ${row.momentum}/100 · LP ${row.lpLockedPct == null ? '?' : Math.round(row.lpLockedPct)}% · Top10 ${Math.round(row.top10Pct)}%</small></div><div class="degen-pnl ${row.eligible ? 'positive' : 'negative'}">${row.eligible ? 'AUTO' : escapeHtml(row.reason)}</div></div>`).join('');
  } catch (error) {
    host.innerHTML = `<p class="degen-empty">${escapeHtml(error.message || 'Could not load candidates')}</p>`;
  }
}

$('degenForm').addEventListener('submit', async event => {
  event.preventDefault();
  const note = $('degenSaveNote');
  if (!token()) { note.textContent = 'Sign in with Google from Account/Rewards first.'; return; }
  const enabled = $('degenEnabled').checked;
  if (enabled && !window.confirm('Enable real automatic buys with the custodial wallet? New tokens can lose 100%.')) return;
  const button = $('degenSave');
  button.disabled = true;
  note.textContent = 'Saving…';
  try {
    await get('/config', {
      method: 'POST',
      headers: authHeaders(true),
      body: JSON.stringify({
        amountUsd: Number($('degenAmount').value),
        takeProfitPct: Number($('degenTp').value),
        stopLossPct: Number($('degenSl').value),
        maxDailyUsd: Number($('degenDaily').value),
        enabled
      })
    });
    note.textContent = enabled ? 'Automatic execution enabled.' : 'Automatic execution paused.';
    await loadStatus();
  } catch (error) {
    note.textContent = String(error.message || error);
  } finally {
    button.disabled = false;
  }
});

$('degenRefresh').addEventListener('click', () => { void loadCandidates(); });
void loadStatus();
void loadCandidates();
setInterval(() => { void loadStatus(); }, 20000);
setInterval(() => { void loadCandidates(); }, 60000);
