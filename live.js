
const EMBEDDED = new URLSearchParams(location.search).get('embedded') === '1';
if (EMBEDDED) {
  document.documentElement.classList.add('live-embedded');
  document.body.classList.add('live-embedded');
  for (const link of document.querySelectorAll('a[href="/"]')) {
    link.addEventListener('click', event => {
      event.preventDefault();
      try { parent.postMessage({type: 'jamddmaj-live-close'}, location.origin); } catch {}
    });
  }
}

const API_BASE = 'https://157.230.54.133';
const SESSION_KEY = 'jamdWebTrialSession';
const state = { token: '', exchanges: [], connections: [], positions: [], audit: [], loaded: false, betaAccess: false };

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));
const money = value => Number.isFinite(Number(value)) ? Number(value).toLocaleString(undefined, {maximumFractionDigits: 2, minimumFractionDigits: 2}) : '—';
const price = value => Number.isFinite(Number(value)) && Number(value) !== 0 ? Number(value).toLocaleString(undefined, {maximumFractionDigits: 6}) : '—';

function readToken() {
  try { return sessionStorage.getItem(SESSION_KEY) || ''; } catch { return ''; }
}

function toast(message, bad = false) {
  const node = $('liveToast');
  node.textContent = message;
  node.style.borderColor = bad ? 'rgba(251,113,133,.55)' : 'var(--line)';
  node.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { node.hidden = true; }, 4200);
}

function alertBox(message, bad = true) {
  const node = $('liveAlert');
  if (!message) { node.hidden = true; node.textContent = ''; return; }
  node.hidden = false;
  node.textContent = message;
  node.style.borderColor = bad ? 'rgba(251,113,133,.5)' : 'rgba(52,211,153,.5)';
  node.style.background = bad ? 'rgba(76,5,25,.4)' : 'rgba(6,78,59,.35)';
  node.style.color = bad ? '#fecdd3' : '#a7f3d0';
}

async function api(path, {method = 'GET', body} = {}) {
  if (!state.token) throw Object.assign(Error('Sign in to JamdDmaj first.'), {status: 401});
  const response = await fetch(API_BASE + path, {
    method,
    cache: 'no-store',
    redirect: 'error',
    headers: {
      Authorization: `Bearer ${state.token}`,
      ...(body ? {'Content-Type': 'application/json'} : {})
    },
    ...(body ? {body: JSON.stringify(body)} : {}),
    signal: AbortSignal.timeout(30000)
  });
  let payload = {};
  try { payload = await response.json(); } catch {}
  if (!response.ok) {
    if (response.status === 401) showAuth();
    throw Object.assign(Error(payload?.error?.code || `Request failed (${response.status})`), {status: response.status});
  }
  return payload;
}

function setAuthStatus(message) { $('liveAuthStatus').textContent = message; }

function loadGoogleScript() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-live-google]');
    if (existing) { existing.addEventListener('load', resolve, {once: true}); existing.addEventListener('error', reject, {once: true}); return; }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.dataset.liveGoogle = '1';
    script.onload = resolve;
    script.onerror = () => reject(new Error('Google sign-in could not be loaded.'));
    document.head.appendChild(script);
  });
}

async function startLiveGoogle() {
  const button = $('liveGoogleBtn');
  button.disabled = true;
  setAuthStatus('Opening Google…');
  try {
    const root = window.JAMD_API_BASE || '';
    const configResponse = await fetch(root + '/api/account?t=' + Date.now(), {cache: 'no-store', signal: AbortSignal.timeout(15000)});
    const config = await configResponse.json().catch(() => ({}));
    if (!config?.google?.enabled || !config.google.clientId) throw new Error('Google sign-in is not configured yet.');
    await loadGoogleScript();
    const accessToken = await new Promise((resolve, reject) => {
      const client = google.accounts.oauth2.initTokenClient({
        client_id: config.google.clientId,
        scope: 'openid email profile',
        callback: response => response?.access_token ? resolve(response.access_token) : reject(new Error('Google did not return access.')),
        error_callback: () => reject(new Error('Google sign-in was cancelled.'))
      });
      client.requestAccessToken({prompt: 'consent'});
    });
    setAuthStatus('Creating your JamdDmaj session…');
    const response = await fetch(root + '/api/account', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({action: 'google', accessToken}),
      signal: AbortSignal.timeout(30000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.error?.message || 'Google sign-in failed.');
    const token = data?.webTrial?.token;
    if (!/^[a-f0-9]{64}$/.test(token || '')) throw new Error('The account session was not issued.');
    sessionStorage.setItem(SESSION_KEY, token);
    state.token = token;
    $('liveAuth').hidden = true;
    await load();
    toast('Signed in. Your exchange connections are isolated to this account.');
  } catch (error) {
    setAuthStatus(error.message || 'Google sign-in failed.');
  } finally {
    button.disabled = false;
  }
}
function friendlyError(code, exchange = '') {
  const map = {
    'exchange-credentials-invalid': 'The exchange rejected the API key, secret or passphrase. Check that you selected the correct exchange and that the key is active.',
    'live-passphrase-required': 'This exchange requires the API passphrase.',
    'live-withdrawal-permission-enabled': 'This API key has withdrawal permission enabled. Create a trade-only key with withdrawals disabled.',
    'live-trading-permission-required': 'This API key cannot trade futures. Enable futures trading permission.',
    'live-credentials-invalid': 'The API key or secret is incomplete.',
    'live-exchange-unsupported': 'This exchange is not supported by the current adapter.',
    'live-rate-limited': 'Too many attempts. Wait a minute and try again.'
  };
  const message = map[String(code || '').toLowerCase()] || String(code || 'The exchange connection failed.');
  return exchange ? `${message} (${exchange})` : message;
}
function showAuth() {
  $('liveAuth').hidden = false;
  $('liveWorkspace').hidden = true;
  $('liveShareView').hidden = true;
}

function renderExchangeOptions() {
  const select = $('liveExchange');
  select.innerHTML = state.exchanges.map(item =>
    `<option value="${esc(item.id)}" data-passphrase="${item.passphrase ? '1' : '0'}">${esc(item.label)}${item.verified === true ? '' : ' · beta verification pending'}</option>`
  ).join('');
  togglePassphrase();
}

function togglePassphrase() {
  const option = $('liveExchange').selectedOptions[0];
  const needed = option?.dataset.passphrase === '1';
  $('livePassphraseLabel').hidden = !needed;
  $('livePassphrase').required = needed;
}

function renderConnections() {
  const host = $('liveConnections');
  $('liveEmpty').hidden = state.connections.length > 0;
  host.innerHTML = state.connections.map(connection => {
    const balance = connection.balance || {};
    const live = connection.config?.liveEnabled === true;
    const verified = state.exchanges.find(item => item.id === connection.exchange)?.verified === true;
    const statusClass = connection.status === 'connected' ? 'ok' : 'bad';
    const permissions = connection.permissions || {};
    const permissionBlocked = permissions.withdrawals === true || permissions.trading === false;
    const permissionLabel = permissions.checked === false
      ? 'Key permissions not exposed by this exchange'
      : permissions.withdrawals === true
        ? 'Withdrawal permission detected — live blocked'
        : permissions.trading === false
          ? 'Read-only API key — live blocked'
          : permissions.checked === true ? 'API permissions checked' : 'Permissions not checked';
    const noDailyLossLimit = Number(connection.config?.dailyLossUsd ?? 50) === 0;
    return `<article class="live-card live-connection" data-id="${esc(connection.id)}">
      <div class="live-connection-head">
        <div>
          <div class="live-exchange-name">${esc(labelFor(connection.exchange))}</div>
          <div class="live-connection-meta">${esc(connection.exchange)}</div>
          <label class="live-name-field">Account name<input data-field="label" maxlength="40" value="${esc(connection.label)}" aria-label="Account name"></label>
        </div>
        <span class="live-pill">${live ? 'LIVE' : 'PAUSED'}</span>
      </div>
      <div class="live-balance">
        <strong>${money(balance.total ?? balance.free)} <small>USDT</small></strong>
        <span>Available ${money(balance.free)}</span>
      </div>
      <div class="live-config">
        <label>Margin / trade (USDT)<input data-field="marginUsd" type="number" min="10" max="1000" step="1" value="${esc(connection.config?.marginUsd ?? 25)}"></label>
        <label>Leverage<select data-field="leverage">${[2, 3, 5, 10, 15, 20].map(value => `<option value="${value}" ${Number(connection.config?.leverage) === value ? 'selected' : ''}>${value}×</option>`).join('')}</select></label>
        <label>Trades at once<input data-field="maxOpen" type="number" min="1" max="10" step="1" value="${esc(connection.config?.maxOpen ?? 1)}"></label>
        <label>Protection (ROE %)<input data-field="protectionRoe" type="number" min="0.5" max="50" step="0.5" value="${esc(connection.config?.protectionRoe ?? 4)}"></label>
        <label>Daily loss limit (USDT)<input data-field="dailyLossUsd" type="number" min="0" max="1000" step="1" value="${esc(connection.config?.dailyLossUsd ?? 50)}" ${noDailyLossLimit ? 'disabled' : ''}></label>
        <label class="live-check live-no-limit"><input data-field="noDailyLossLimit" type="checkbox" ${noDailyLossLimit ? 'checked' : ''}><span>No daily loss limit (higher risk)</span></label>
      </div>
      <div class="live-connection-actions">
        <button class="live-button ghost" data-action="save" type="button">Save</button>
        <button class="live-button ghost" data-action="refresh" type="button">Refresh</button>
        <button class="live-button ${live ? 'live-toggle on' : 'live-toggle'}" data-action="live" type="button" ${live ? '' : verified && state.betaAccess && !permissionBlocked ? '' : 'disabled'}>${live ? 'Turn live off' : !verified ? 'Verification pending' : permissionBlocked ? 'Key not eligible' : state.betaAccess ? 'Turn live on' : 'Beta access required'}</button>
        <button class="live-button ghost" data-action="delete" type="button">Disconnect</button>
      </div>
      <small class="live-status ${statusClass}">${esc(connection.status || 'unknown')}${connection.lastError ? ` · ${esc(connection.lastError)}` : ''} · ${esc(permissionLabel)}</small>
    </article>`;
  }).join('');

  host.querySelectorAll('.live-connection').forEach(card => {
    const id = card.dataset.id;
    const dailyLossInput = card.querySelector('[data-field="dailyLossUsd"]');
    const noDailyLoss = card.querySelector('[data-field="noDailyLossLimit"]');
    noDailyLoss.addEventListener('change', () => {
      dailyLossInput.disabled = noDailyLoss.checked;
      if (!noDailyLoss.checked && !Number(dailyLossInput.value)) dailyLossInput.value = '50';
    });
    card.querySelector('[data-action="save"]').addEventListener('click', () => saveConfig(id, card));
    card.querySelector('[data-action="refresh"]').addEventListener('click', () => refreshConnection(id, card));
    card.querySelector('[data-action="live"]').addEventListener('click', () => toggleLive(id, card));
    card.querySelector('[data-action="delete"]').addEventListener('click', () => deleteConnection(id));
  });
}

function labelFor(id) {
  return state.exchanges.find(item => item.id === id)?.label || id;
}

async function saveConfig(id, card) {
  const number = field => Number(card.querySelector(`[data-field="${field}"]`).value);
  const button = card.querySelector('[data-action="save"]');
  button.disabled = true;
  try {
    await api(`/live/connections/${id}/config`, {
      method: 'POST',
      body: {
        label: String(card.querySelector('[data-field="label"]').value || '').trim(),
        marginUsd: number('marginUsd'),
        leverage: number('leverage'),
        maxOpen: number('maxOpen'),
        protectionRoe: number('protectionRoe'),
        dailyLossUsd: card.querySelector('[data-field="noDailyLossLimit"]').checked ? 0 : number('dailyLossUsd')
      }
    });
    toast('Settings saved.');
    await loadStatus();
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
  }
}

async function refreshConnection(id, card) {
  const button = card.querySelector('[data-action="refresh"]');
  button.disabled = true;
  button.textContent = 'Checking…';
  try {
    await api(`/live/connections/${id}/refresh`, {method: 'POST'});
    await loadStatus();
    await loadPositions();
    await loadAudit();
    toast('Connection verified.');
  } catch (error) {
    toast(error.message, true);
  } finally {
    button.disabled = false;
    button.textContent = 'Refresh';
  }
}

async function toggleLive(id, card) {
  if (!state.betaAccess) { toast('Live execution is limited to approved beta accounts.', true); return; }
  const connection = state.connections.find(item => item.id === id);
  if (state.exchanges.find(item => item.id === connection?.exchange)?.verified !== true) { toast('This exchange is still in verification and cannot execute live yet.', true); return; }
  const permissions = connection?.permissions || {};
  if (permissions.withdrawals === true || permissions.trading === false) { toast('This API key is not eligible for live trading.', true); return; }
  const enabled = connection?.config?.liveEnabled === true;
  if (!enabled) {
    if (!$('liveConsent').checked) { toast('Accept the risk disclosure before turning live on.', true); return; }
    if (!$('liveEligibility').checked) { toast('Confirm your legal eligibility before turning live on.', true); return; }
    if (!window.confirm('Turn live trading on? JamdDmaj will place real orders on this exchange using your configured risk.')) return;
  }
  try {
    await api(`/live/connections/${id}/live`, {method: 'POST', body: {enabled: !enabled, consent: true, termsVersion: 'live-risk-v1', eligibility: $('liveEligibility').checked}});
    toast(enabled ? 'Live turned off.' : 'Live turned on.');
    await loadStatus();
  } catch (error) {
    toast(error.message, true);
  }
}

async function deleteConnection(id) {
  if (!window.confirm('Disconnect this exchange? Open positions are not closed automatically.')) return;
  try {
    await api(`/live/connections/${id}/delete`, {method: 'POST'});
    toast('Exchange disconnected.');
    await loadStatus();
  } catch (error) {
    toast(error.message, true);
  }
}

function renderAudit() {
  const host = $('liveAudit');
  const rows = state.audit || [];
  $('liveAuditEmpty').hidden = rows.length > 0;
  host.innerHTML = rows.slice(0, 12).map(event => '<div class="live-position"><div class="live-position-main"><strong>' + esc(event.type) + '</strong><small>' + new Date(event.at).toLocaleString() + '</small></div><div class="live-position-cell" style="grid-column: 2 / -1"><span>Details</span><b>' + esc(event.detail || '—') + '</b></div></div>').join('');
}
function renderPositions() {
  const host = $('livePositions');
  const rows = state.positions || [];
  $('livePositionsEmpty').hidden = rows.length > 0;
  $('livePositionCount').textContent = `${rows.length} open`;
  host.innerHTML = rows.map(position => {
    const pnl = Number(position.unrealizedPnl || 0);
    const pnlClass = pnl >= 0 ? 'live-positive' : 'live-negative';
    return `<article class="live-position">
      <div class="live-position-main"><strong>${esc(position.symbol)}</strong><small>${esc(position.exchange)} · ${esc(position.leverage)}× · ${String(position.side).toUpperCase()}</small></div>
      <div class="live-position-cell"><span>Entry</span><b>${price(position.entry)}</b></div>
      <div class="live-position-cell"><span>Mark</span><b>${price(position.mark)}</b></div>
      <div class="live-position-cell"><span>Margin</span><b>${money(position.marginUsd)} USDT</b></div>
      <div class="live-position-cell"><span>PnL</span><b class="${pnlClass}">${pnl >= 0 ? '+' : ''}${money(pnl)}</b></div>
      <button class="live-button ghost" data-share="${esc(position.id)}" type="button">Share</button>
    </article>`;
  }).join('');
  host.querySelectorAll('[data-share]').forEach(button => button.addEventListener('click', () => sharePosition(button.dataset.share)));
}

let liveShareBlob = null;
let liveShareDataUrl = '';
let liveShareFilename = 'JamdDmaj-Live-trade.png';
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('PNG export failed.'));
    reader.readAsDataURL(blob);
  });
}

function liveSharePair(symbol) {
  return String(symbol || '').replace(':USDT', '').replace('/USDT', ' / USDT').replace('/USD', ' / USD');
}

function drawLiveShareCard(position, url) {
  const canvas = $('liveShareCanvas');
  if (!canvas) throw new Error('Share canvas unavailable.');
  const c = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const pnl = Number(position.unrealizedPnl || 0);
  const accent = pnl >= 0 ? '#5eead4' : '#fb7185';
  const gradient = c.createLinearGradient(0, 0, W, H);
  gradient.addColorStop(0, '#07111f'); gradient.addColorStop(0.55, '#0b1b2d'); gradient.addColorStop(1, '#10283a');
  c.fillStyle = gradient; c.fillRect(0, 0, W, H);
  c.globalAlpha = 0.16; c.fillStyle = accent; c.beginPath(); c.arc(W - 110, 40, 300, 0, Math.PI * 2); c.fill(); c.globalAlpha = 1;
  c.strokeStyle = 'rgba(148, 180, 205, .28)'; c.lineWidth = 2; c.strokeRect(28, 28, W - 56, H - 56);
  const text = (value, x, y, size, color = '#e8f1fb', weight = '600', max = W - 120) => {
    c.fillStyle = color; c.font = weight + ' ' + size + 'px Inter, system-ui, sans-serif';
    let current = size; while (c.measureText(value).width > max && current > 15) { current -= 1; c.font = weight + ' ' + current + 'px Inter, system-ui, sans-serif'; }
    c.fillText(value, x, y);
  };
  text('JamdDmaj', 64, 92, 34, '#5eead4', '800');
  text('LIVE  ·  SHARED POSITION', 64, 122, 15, '#93a7bd', '700');
  text(liveSharePair(position.symbol), 64, 220, 54, '#e8f1fb', '800');
  text(String(position.side || '').toUpperCase(), 64, 262, 24, accent, '800');
  text((pnl >= 0 ? '+' : '') + money(pnl) + ' USDT', 64, 370, 78, accent, '800');
  text('UNREALIZED PNL', 64, 402, 16, '#93a7bd', '700');
  const items = [
    ['ENTRY', price(position.entry)],
    ['MARK', price(position.mark)],
    ['LEVERAGE', String(position.leverage || '—') + '×'],
    ['MARGIN', money(position.marginUsd) + ' USDT'],
    ['TP', price(position.tp)],
    ['SL', price(position.sl)]
  ];
  const startX = 64, startY = 458, boxW = 168, boxH = 74, gap = 12;
  items.forEach((item, index) => {
    const x = startX + index * (boxW + gap), y = startY;
    c.fillStyle = 'rgba(255,255,255,.045)'; c.fillRect(x, y, boxW, boxH);
    c.strokeStyle = 'rgba(148,180,205,.22)'; c.strokeRect(x, y, boxW, boxH);
    text(item[0], x + 14, y + 25, 12, '#93a7bd', '800', boxW - 28);
    text(item[1], x + 14, y + 55, 21, '#e8f1fb', '800', boxW - 28);
  });
  text('Snapshot of an open position. Unrealized PnL before fees and funding.', 64, H - 78, 15, '#93a7bd', '500', W - 300);
  text('jamddmaj.com/live', 64, H - 48, 17, '#5eead4', '800');
  text('BETA', W - 126, H - 48, 15, '#fbbf24', '800', 70);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG export failed.')), 'image/png'));
}

async function openLiveShareDialog(position, url) {
  const dialog = $('liveShareDialog');
  if (!dialog || !position) return;
  liveShareBlob = await drawLiveShareCard(position, url);
  liveShareDataUrl = await blobToDataUrl(liveShareBlob);
  liveShareFilename = 'JamdDmaj-Live-' + String(position.symbol || 'trade').replace(/[^A-Za-z0-9]+/g, '-').replace(/-+$/g, '') + '.png';
  $('liveShareUrl').value = url;
  $('liveShareNote').textContent = 'Snapshot of ' + liveSharePair(position.symbol) + ' · unrealized PnL before fees and funding.';
  $('liveShareImage').hidden = !(navigator.share && navigator.canShare);
  if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
}

function closeLiveShareDialog() {
  const dialog = $('liveShareDialog');
  if (dialog?.open) dialog.close();
  liveShareBlob = null;
  liveShareDataUrl = '';
}

async function copyLiveShareUrl() {
  const url = $('liveShareUrl')?.value || '';
  if (url && navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
  toast(url ? 'Share link copied.' : 'Share link unavailable.', !url);
}

function nativeSaveImagePlugin() {
  const plugin = window.Capacitor?.Plugins?.SaveImage;
  return plugin && typeof plugin.save === 'function' ? plugin : null;
}

async function downloadLiveShareImage() {
  if (!liveShareDataUrl) {
    toast('Image is still preparing. Try again in a moment.', true);
    return;
  }
  const nativePlugin = nativeSaveImagePlugin();
  if (nativePlugin) {
    try {
      const saved = await nativePlugin.save({dataUrl: liveShareDataUrl, fileName: liveShareFilename});
      toast('Saved to ' + (saved?.location || 'Downloads/JamdDmaj'));
      return;
    } catch (error) {
      toast('Native save failed. Trying browser download…', true);
    }
  }
  const link = document.createElement('a');
  link.href = liveShareDataUrl;
  link.download = liveShareFilename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  toast('Download started. If nothing happens, tap Open image.');
}

function openLiveShareImage() {
  if (!liveShareBlob) return;
  const url = URL.createObjectURL(liveShareBlob);
  const opened = window.open(url, '_blank', 'noopener,noreferrer');
  if (!opened) {
    toast('Popup blocked. Allow popups or use Share image.', true);
    URL.revokeObjectURL(url);
    return;
  }
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function shareLiveImage() {
  if (!liveShareBlob || !navigator.share) return;
  const file = new File([liveShareBlob], liveShareFilename, {type: 'image/png'});
  if (navigator.canShare && !navigator.canShare({files: [file]})) { toast('Image sharing is not available on this device.', true); return; }
  try { await navigator.share({files: [file], title: 'JamdDmaj Live trade'}); }
  catch (error) { if (error.name !== 'AbortError') toast(error.message, true); }
}

$('liveShareClose')?.addEventListener('click', closeLiveShareDialog);
$('liveShareCopy')?.addEventListener('click', copyLiveShareUrl);
$('liveShareDownload')?.addEventListener('click', downloadLiveShareImage);
$('liveShareOpen')?.addEventListener('click', openLiveShareImage);
$('liveShareImage')?.addEventListener('click', shareLiveImage);
$('liveShareDialog')?.addEventListener('close', () => { liveShareBlob = null; liveShareDataUrl = ''; });

async function sharePosition(id) {
  try {
    const result = await api(`/live/positions/${id}/share`, {method: 'POST'});
    const url = result?.share?.url || '';
    const position = state.positions.find(item => item.id === id);
    if (!url) throw new Error('Share link could not be created.');
    await openLiveShareDialog(position, url);
    toast('Share image ready.');
  } catch (error) {
    toast(error.message, true);
  }
}

async function loadStatus() {
  const status = await api('/live/status');
  state.connections = status.connections || [];
  renderConnections();
}

async function loadPositions() {
  const positions = await api('/live/positions');
  state.positions = positions.positions || [];
  renderPositions();
}

async function loadAudit() {
  const audit = await api('/live/audit');
  state.audit = audit.events || [];
  renderAudit();
}

function renderEngineStatus(health = {}) {
  const strip = $('liveEngineStrip');
  const engine = health.engine || {};
  const summary = engine.lastSummary || {};
  if (!engine.enabled) { strip.innerHTML = '<b class="bad">Execution engine offline</b>'; strip.hidden = false; return; }
  const reasons = (engine.lastRejected || []).slice(0, 2).map(item => `${esc(item.pair)} ${esc(item.side)}: ${esc(item.reason)}`);
  strip.innerHTML = `<b class="ok">Engine live</b><span>observed <b>${Number(summary.observed || 0)}</b></span><span>Bitget-ready <b>${Number(summary.eligible || 0)}</b></span><span>accounts <b>${Number(summary.connections || 0)}</b></span>${reasons.length ? `<span class="bad">${reasons.join(' · ')}</span>` : '<span>No pending rejection</span>'}`;
  strip.hidden = false;
}
async function refreshConnectionsQuietly() {
  if (!state.token || document.hidden) return;
  if (document.activeElement?.closest?.('#liveConnections')) return;
  try {
    const [connections, positions, health] = await Promise.all([
      api('/live/connections'),
      api('/live/positions'),
      fetch(API_BASE + '/live/health', {cache: 'no-store', signal: AbortSignal.timeout(15000)}).then(r => r.json()).catch(() => ({}))
    ]);
    state.connections = connections.connections || [];
    state.positions = positions.positions || [];
    renderConnections();
    renderPositions();
    renderEngineStatus(health);
  } catch {}
}
setInterval(refreshConnectionsQuietly, 45000);
async function load() {
  try {
    const [me, exchanges, status, positions, health] = await Promise.all([
      api('/live/me'),
      api('/live/exchanges'),
      api('/live/status'),
      api('/live/positions'),
      fetch(API_BASE + '/live/health', {cache: 'no-store', signal: AbortSignal.timeout(15000)}).then(r => r.json()).catch(() => ({}))
    ]);
    state.exchanges = exchanges.exchanges || [];
    state.connections = status.connections || [];
    state.positions = positions.positions || [];
    state.betaAccess = me?.betaAccess !== false;
    renderExchangeOptions();
    renderConnections();
    renderPositions();
    renderEngineStatus(health);
    await loadAudit();
    $('liveAuth').hidden = true;
    $('liveWorkspace').hidden = false;
    $('liveShareView').hidden = true;
    state.loaded = true;
    if (me?.betaAccess === false) alertBox('Private beta: you can connect and verify an exchange, but live execution requires an approved account.', false);
    else if (me?.engineEnabled === false) alertBox('Execution engine is starting. Connections and balances are live; automatic orders will be enabled after the final safety check.', false);
    else $('liveAlert').hidden = true;
  } catch (error) {
    if (error.status === 401) showAuth();
    else alertBox(error.message || 'Could not load JamdDmaj Live.');
  }
}

async function loadShare(token) {
  $('liveWorkspace').hidden = true;
  $('liveAuth').hidden = true;
  $('liveShareView').hidden = false;
  try {
    const response = await fetch(`${API_BASE}/live/share/${encodeURIComponent(token)}`, {cache: 'no-store', signal: AbortSignal.timeout(20000)});
    const payload = await response.json();
    if (!response.ok) throw Error(payload?.error?.code || 'Share not found');
    const share = payload.share || {};
    const pnl = Number(share.unrealizedPnl || 0);
    $('liveShareCard').innerHTML = `<div class="live-brand"><span class="live-mark">JD</span><span><strong>JamdDmaj <em>Live</em></strong><small>Shared trade</small></span></div>
      <p class="live-share-symbol">${esc(share.symbol)} <span class="${pnl >= 0 ? 'live-positive' : 'live-negative'}">${pnl >= 0 ? '+' : ''}${money(pnl)} USDT</span></p>
      <div class="live-share-grid">
        <div><span>Side</span><b>${esc(String(share.side || '').toUpperCase())}</b></div>
        <div><span>Exchange</span><b>${esc(share.exchange)}</b></div>
        <div><span>Entry</span><b>${price(share.entry)}</b></div>
        <div><span>Mark</span><b>${price(share.mark)}</b></div>
        <div><span>Leverage</span><b>${esc(share.leverage)}×</b></div>
        <div><span>Margin</span><b>${money(share.marginUsd)} USDT</b></div>
      </div>
      <p class="live-fine">Shared from JamdDmaj Live. Past performance does not guarantee future results.</p>`;
  } catch (error) {
    $('liveShareCard').innerHTML = `<div class="live-alert">This shared trade is no longer available.</div>`;
  }
}

function wire() {
  document.querySelectorAll('[data-help]').forEach(button => {
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      const panel = $('liveConnectHelp');
      if (!panel) return;
      const close = document.createElement('button');
      close.type = 'button'; close.className = 'live-help-close'; close.textContent = 'Got it';
      close.addEventListener('click', () => { panel.hidden = true; });
      panel.replaceChildren(document.createTextNode(button.dataset.help || 'Help unavailable.'), close);
      panel.hidden = false;
      panel.scrollIntoView({block: 'nearest', behavior: 'smooth'});
    });
  });
  $('liveExchange').addEventListener('change', togglePassphrase);
  $('liveGoogleBtn').addEventListener('click', startLiveGoogle);
  $('liveConnectForm').addEventListener('submit', async event => {
    event.preventDefault();
    alertBox('');
    const button = $('liveConnectBtn');
    button.disabled = true;
    button.textContent = 'Verifying exchange…';
    try {
      const option = $('liveExchange').selectedOptions[0];
      await api('/live/connect', {
        method: 'POST',
        body: {
          exchange: $('liveExchange').value,
          label: $('liveLabel').value.trim() || option?.textContent || '',
          apiKey: $('liveApiKey').value.trim(),
          secret: $('liveApiSecret').value.trim(),
          passphrase: $('livePassphrase').value.trim(),
          consent: $('liveConsent').checked
        }
      });
      $('liveApiKey').value = '';
      $('liveApiSecret').value = '';
      $('livePassphrase').value = '';
      toast('Exchange connected and balance verified.');
      await loadStatus();
      await loadPositions();
    } catch (error) {
      const message = friendlyError(error.message, $('liveExchange').selectedOptions[0]?.textContent || $('liveExchange').value);
      alertBox(message);
      toast(message, true);
    } finally {
      button.disabled = false;
      button.textContent = 'Verify and connect';
    }
  });
  $('liveRefreshAll').addEventListener('click', async () => {
    for (const connection of state.connections) {
      try { await api(`/live/connections/${connection.id}/refresh`, {method: 'POST'}); } catch {}
    }
    await loadStatus();
    await loadPositions();
    toast('Connections refreshed.');
  });
}

async function boot() {
  wire();
  state.token = readToken();
  const share = new URLSearchParams(location.search).get('share');
  if (share) { await loadShare(share); return; }
  if (!state.token) { showAuth(); return; }
  await load();
}

boot();
