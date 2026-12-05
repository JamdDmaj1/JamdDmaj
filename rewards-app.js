import {t, setLanguage, getLanguage, applyTranslations, actionLabel, platformLabel, errorMessage, localizeNote, statusLabel, ledgerLabel} from './rewards-i18n.js';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));
const money = value => Number(value || 0).toFixed(2) + ' USDC';
const API_BASE = window.REWARDS_API_BASE || '';
const EMBEDDED = window.self !== window.top;
const NATIVE_EMBED = EMBEDDED && new URLSearchParams(location.search).get('native') === '1';
const MOBILE_BROWSER = new URLSearchParams(location.search).get('mobile') === '1';
const AUTH_BASE = API_BASE ? 'https://157-230-54-133.sslip.io/rewards-api' : '';
const state = {
  config: null,
  me: null,
  tasks: [],
  notifications: [],
  notificationPrefs: null,
  notificationUnread: 0,
  wallet: null,
  tickets: [],
  submissions: [],
  admin: null,
  activeTab: 'tasks',
  task: null,
  submission: null,
  timer: null,
  startedAt: 0,
  linkOpenedAt: 0,
  elapsed: 0,
  duration: 30,
  screenshotData: null,
  scrollMax: 0,
  parsed: null,
  selectedActions: [],
  vault: null,
  adminTimer: null
};

async function api(path, options = {}) {
  const savedToken = localStorage.getItem('rewardsToken') || '';
  const directAuth = path.startsWith('/api/auth/');
  const url = directAuth ? `${AUTH_BASE}${path}` : `${API_BASE}?path=${encodeURIComponent(path)}`;
  const response = await fetch(url, {
    method: options.method || 'GET',
    headers: {...(options.body ? {'Content-Type': 'application/json'} : {}), ...(savedToken ? {Authorization: `Bearer ${savedToken}`} : {})},
    body: options.body ? JSON.stringify(options.body) : undefined,
    credentials: directAuth ? 'omit' : 'same-origin',
    cache: 'no-store'
  });
  let data = {};
  try { data = await response.json(); } catch {}
  if (data?.token) localStorage.setItem('rewardsToken', data.token);
  if (path.includes('/auth/logout')) localStorage.removeItem('rewardsToken');
  if (!response.ok) {
    if (response.status === 401) {
      state.me = null;
      showWelcome();
    }
    throw Object.assign(new Error(data?.error?.code || `Request failed (${response.status})`), {status: response.status});
  }
  return data;
}

function toast(message) {
  const node = $('toast');
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { node.hidden = true; }, 4200);
}

async function init() {
  try {
    state.config = await api('/api/config');
    $('modeBadge').textContent = state.config.testMode ? t('testMode') : 'BETA';
    if (state.config.testMode) $('modeBadge').hidden = false;
    await loadMe();
    void updatePushState();
  } catch (error) {
    toast(errorMessage(error.message));
  }
}

async function loadMe() {
  const data = await api('/api/me');
  state.me = data.user;
  state.balance = data.balance;
  state.country = data.country;
  state.usAllowed = data.usAllowed;
  state.hasOwner = data.hasOwner;
  state.canClaimOwner = data.canClaimOwner;
  state.isOwner = data.isOwner;
  renderAuth();
  if (state.me) {
    $('welcome').hidden = true;
    $('app').hidden = false;
    $('headerBalance').textContent = money(state.balance);
    if ($('xUsername')) $('xUsername').value = state.me.xUsername || '';
    document.querySelector('.tab.owner-only').hidden = !state.isOwner;
    if (!state.isOwner && state.activeTab === 'owner') switchTab('tasks');
    $('usBlock').hidden = state.usAllowed !== false;
    if (state.usAllowed === false) {
      $('taskList').innerHTML = '';
      $('taskEmpty').hidden = false;
      $('taskEmpty').textContent = t('usOnlyTasks');
      return;
    }
    await refreshAll();
    updateMobileReturn();
  } else {
    showWelcome();
  }
}

function showWelcome() {
  if ($('mobileReturn')) $('mobileReturn').hidden = true;
  $('welcome').hidden = false;
  $('app').hidden = true;
  $('authArea').innerHTML = '';
  const authCard = $('authCard');
  authCard.hidden = false;
  $('claimCard').hidden = true;
  if (state.config?.googleEnabled) {
    loadGoogle();
  } else {
    $('authFine').textContent = t('googleNotConfigured');
  }
  $('devLoginForm').hidden = !state.config?.devLogin;
  if (!state.hasOwner && state.config?.googleEnabled) {
    $('authFine').textContent = t('googleRequiredOwner');
  }
}

function renderAuth() {
  if (!state.me) return;
  $('authArea').innerHTML = `<span class="user-chip">${state.me.picture ? `<img src="${esc(state.me.picture)}" alt="">` : ''}${esc(state.me.email)}${state.isOwner ? ' · ' + t('owner') : ''}</span><button class="button ghost small" id="logoutButton" type="button">Sign out</button>`;
  $('logoutButton').addEventListener('click', async () => {
    await api('/api/auth/logout', {method: 'POST'}).catch(() => {});
    state.me = null;
    showWelcome();
  });
  $('authCard').hidden = true;
  $('claimCard').hidden = !(state.canClaimOwner && !state.isOwner);
}

async function loadGoogle() {
  if (NATIVE_EMBED) {
    renderGoogleButton();
    return;
  }
  if (window.google?.accounts?.id) {
    renderGoogleButton();
    return;
  }
  if (!document.querySelector('script[data-google-gsi]')) {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.googleGsi = '1';
    script.onload = renderGoogleButton;
    document.head.appendChild(script);
  }
}

function renderGoogleButton() {
  if (state.me) return;
  const host = $('googleButton');
  if (!host) return;
  if (NATIVE_EMBED) {
    host.innerHTML = `<button class="button primary google-mobile" id="googleMobileButton" type="button">${esc(t('googleContinue'))}</button>`;
    $('googleMobileButton').addEventListener('click', startMobileGoogle);
    return;
  }
  if (!window.google?.accounts?.id || !state.config?.googleClientId) return;
  window.google.accounts.id.initialize({
    client_id: state.config.googleClientId,
    callback: async response => {
      try {
        await api('/api/auth/google', {method: 'POST', body: {credential: response.credential}});
        await loadMe();
      } catch (error) {
        toast(errorMessage(error.message));
      }
    }
  });
  host.innerHTML = '';
  window.google.accounts.id.renderButton(host, {theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with', width: 260});
}

function startMobileGoogle() {
  const state = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
  try { localStorage.setItem('rewardsOAuthState', state); } catch {}
  const url = new URL(location.origin + '/rewards.html');
  url.searchParams.set('mobile', '1');
  url.searchParams.set('state', state);
  if (NATIVE_EMBED && window.parent !== window) {
    window.parent.postMessage({type: 'jamd-rewards-open-auth', url: url.href}, '*');
  } else {
    location.href = url.href;
  }
}

function updateMobileReturn() {
  const button = $('mobileReturn');
  if (!button) return;
  button.hidden = !(MOBILE_BROWSER && state.me);
  button.textContent = t('returnToApp');
  if (MOBILE_BROWSER && state.me && !state.mobileReturnAttempted) {
    state.mobileReturnAttempted = true;
    setTimeout(() => { if (!document.hidden) returnToApp(); }, 1200);
  }
}

function returnToApp() {
  const token = localStorage.getItem('rewardsToken') || '';
  if (!token) { toast(t('authText')); return; }
  const state = localStorage.getItem('rewardsOAuthState') || new URLSearchParams(location.search).get('state') || '';
  location.href = `jamddmaj://rewards?token=${encodeURIComponent(token)}&state=${encodeURIComponent(state)}`;
}

if (window.parent !== window) {
  try { window.parent.postMessage({type: 'jamd-rewards-ready'}, '*'); } catch {}
}

window.addEventListener('message', async event => {
  if (event.source !== window.parent) return;
  const nativeOrigins = ['https://localhost', 'capacitor://localhost'];
  if (event.origin !== location.origin && !nativeOrigins.includes(event.origin)) return;
  const data = event.data || {};
  if (data.type !== 'jamd-rewards-auth' || !data.token) return;
  const expected = localStorage.getItem('rewardsOAuthState') || '';
  if (data.state && expected && data.state !== expected) { toast(t('authText')); return; }
  localStorage.setItem('rewardsToken', data.token);
  localStorage.removeItem('rewardsOAuthState');
  try { await loadMe(); } catch (error) { toast(errorMessage(error.message)); }
});

async function refreshAll() {
  await Promise.all([loadTasks(), loadWallet(), loadTickets(), loadNotifications()]);
  if (state.isOwner) await loadAdmin();
}

async function loadNotifications(showNew = false) {
  try {
    const data = await api('/api/notifications');
    const previous = state.notificationUnread;
    state.notifications = data.notifications || [];
    state.notificationPrefs = data.preferences || null;
    state.notificationUnread = Number(data.unread || 0);
    renderNotificationPreferences();
    renderNotifications();
    if (showNew && state.notificationUnread > previous && previous >= 0) toast(t('newTaskNotification'));
  } catch (error) {
    if (error.status !== 403) toast(errorMessage(error.message));
  }
}

function renderNotifications() {
  const badge = $('alertsBadge');
  if (badge) {
    badge.hidden = state.notificationUnread <= 0;
    badge.textContent = String(Math.min(99, state.notificationUnread));
  }
  const host = $('notificationList');
  if (!host) return;
  host.innerHTML = state.notifications.length ? state.notifications.map(item => `<div class="row notification-row"><div><strong>${esc(item.title)}</strong><small>${new Date(item.created_at).toLocaleString()}</small><p>${esc(item.body)}</p></div>${item.read_at ? '' : `<span class="badge">${t('newBadge')}</span>`}</div>`).join('') : `<p class="empty">${t('noNotifications')}</p>`;
}

const PHONE_COUNTRIES = [['1','United States / Canada'],['7','Russia'],['20','Egypt'],['27','South Africa'],['30','Greece'],['31','Netherlands'],['32','Belgium'],['33','France'],['34','Spain'],['39','Italy'],['44','United Kingdom'],['49','Germany'],['51','Peru'],['52','Mexico'],['53','Cuba'],['54','Argentina'],['55','Brazil'],['56','Chile'],['57','Colombia'],['58','Venezuela'],['60','Malaysia'],['61','Australia'],['62','Indonesia'],['63','Philippines'],['64','New Zealand'],['65','Singapore'],['66','Thailand'],['81','Japan'],['82','South Korea'],['84','Vietnam'],['86','China'],['90','Türkiye'],['91','India'],['351','Portugal'],['353','Ireland'],['380','Ukraine'],['502','Guatemala'],['503','El Salvador'],['504','Honduras'],['505','Nicaragua'],['506','Costa Rica'],['507','Panama'],['591','Bolivia'],['593','Ecuador'],['595','Paraguay'],['598','Uruguay'],['971','United Arab Emirates']].sort((a,b)=>b[0].length-a[0].length);
function detectPhone(value) {
  let digits = String(value || '').trim().replace(/[^\d+]/g, '');
  if (!digits) return {valid: false, country: '', code: ''};
  if (digits.startsWith('00')) digits = '+' + digits.slice(2);
  if (!digits.startsWith('+') && digits.length === 10) digits = '+1' + digits;
  if (!digits.startsWith('+') && digits.length === 11 && digits.startsWith('1')) digits = '+' + digits;
  if (!digits.startsWith('+')) return {valid: false, country: '', code: ''};
  const body = digits.slice(1);
  if (!/^\d{7,15}$/.test(body)) return {valid: false, country: '', code: ''};
  const found = PHONE_COUNTRIES.find(([code]) => body.startsWith(code));
  if (!found) return {valid: false, country: '', code: ''};
  return {valid: true, e164: '+' + body, country: found[1], code: '+' + found[0]};
}
function renderWhatsappCountry() {
  const node = $('notifyWhatsappCountry');
  if (!node) return;
  const value = $('notifyWhatsappNumber').value;
  if (!value.trim()) { node.textContent = ''; return; }
  const detected = detectPhone(value);
  node.textContent = detected.valid ? detected.country + ' · ' + detected.code : t('phoneInvalid');
}

function renderNotificationPreferences() {
  const prefs = state.notificationPrefs;
  if (!prefs) return;
  if ($('notifyInApp')) $('notifyInApp').checked = prefs.inApp !== false;
  if ($('notifyEmail')) $('notifyEmail').value = prefs.email || '';
  if ($('notifyEmailEnabled')) $('notifyEmailEnabled').checked = prefs.emailEnabled === true;
  if ($('notifyTelegramChatId')) $('notifyTelegramChatId').value = prefs.telegramChatId || '';
  if ($('notifyTelegramEnabled')) $('notifyTelegramEnabled').checked = prefs.telegramEnabled === true;
  if ($('notifyWhatsappNumber')) $('notifyWhatsappNumber').value = prefs.whatsappNumber || '';
  if ($('notifyWhatsappCountry')) $('notifyWhatsappCountry').textContent = prefs.whatsappCountry ? prefs.whatsappCountry + (detectPhone(prefs.whatsappNumber).code ? ' · ' + detectPhone(prefs.whatsappNumber).code : '') : '';
  if ($('notifyWhatsappEnabled')) $('notifyWhatsappEnabled').checked = prefs.whatsappEnabled === true;
  if ($('notifyXUsername')) $('notifyXUsername').value = prefs.xUsername || state.me?.xUsername || '';
  if ($('notifyXEnabled')) $('notifyXEnabled').checked = prefs.xEnabled === true;
}

async function saveNotificationPreferences(event) {
  event.preventDefault();
  try {
    await api('/api/notifications/preferences', {method: 'POST', body: {
      inApp: $('notifyInApp').checked,
      email: $('notifyEmail').value,
      emailEnabled: $('notifyEmailEnabled').checked,
      telegramChatId: $('notifyTelegramChatId').value,
      telegramEnabled: $('notifyTelegramEnabled').checked,
      whatsappNumber: $('notifyWhatsappNumber').value,
      whatsappEnabled: $('notifyWhatsappEnabled').checked,
      xUsername: $('notifyXUsername').value,
      xEnabled: $('notifyXEnabled').checked
    }});
    toast(t('preferencesSaved'));
    await loadNotifications();
  } catch (error) { toast(errorMessage(error.message)); }
}

function urlBase64ToUint8Array(value) {
  const padding = '='.repeat((4 - value.length % 4) % 4);
  const raw = atob((value + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function connectTelegram() {
  try {
    const data = await api('/api/notifications/telegram/code', {method: 'POST'});
    const opened = window.open(data.deepLink, '_blank', 'noopener');
    if (!opened) toast(data.deepLink);
    toast(t('telegramOpen'));
    setTimeout(() => loadNotifications(), 7000);
  } catch (error) { toast(errorMessage(error.message)); }
}

async function updatePushState() {
  const enable = $('enablePush');
  const disable = $('disablePush');
  const status = $('pushStatus');
  if (!enable || !status) return;
  enable.hidden = false;
  disable.hidden = true;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    enable.hidden = true;
    status.textContent = t('pushUnsupported');
    return;
  }
  if (!state.config?.pushPublicKey) {
    enable.hidden = true;
    status.textContent = t('pushUnavailable');
    return;
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration('/rewards-sw.js');
    const subscription = await registration?.pushManager?.getSubscription();
    if (subscription) {
      enable.hidden = true;
      disable.hidden = false;
      status.textContent = t('pushEnabled');
    } else if (Notification.permission === 'denied') {
      status.textContent = t('pushDenied');
    } else {
      status.textContent = t('pushNotEnabled');
    }
  } catch {
    status.textContent = t('pushUnavailable');
  }
}

async function enablePush() {
  const status = $('pushStatus');
  try {
    if (!state.config?.pushPublicKey) throw Error('push_not_configured');
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') { status.textContent = t('pushDenied'); return; }
    await navigator.serviceWorker.register('/rewards-sw.js', {scope: '/'});
    await navigator.serviceWorker.ready;
    const registration = await navigator.serviceWorker.getRegistration('/rewards-sw.js');
    if (!registration?.active) throw Error('push_worker_not_active');
    const existing = await registration.pushManager.getSubscription();
    const subscription = existing || await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(state.config.pushPublicKey)
    });
    await api('/api/push/subscribe', {method: 'POST', body: {subscription: subscription.toJSON()}});
    await updatePushState();
    toast(t('pushEnabled'));
  } catch (error) {
    if (status) status.textContent = errorMessage(error.message);
    toast(errorMessage(error.message));
  }
}

async function disablePush() {
  try {
    const registration = await navigator.serviceWorker.getRegistration('/rewards-sw.js');
    const subscription = await registration?.pushManager?.getSubscription();
    if (subscription) {
      await api('/api/push/unsubscribe', {method: 'POST', body: {endpoint: subscription.endpoint}}).catch(() => {});
      await subscription.unsubscribe();
    }
    await updatePushState();
    toast(t('pushDisabled'));
  } catch (error) { toast(errorMessage(error.message)); }
}

async function markNotificationsRead() {
  if (!state.notificationUnread) return;
  try { await api('/api/notifications/read', {method: 'POST'}); state.notificationUnread = 0; state.notifications = state.notifications.map(item => ({...item, read_at: item.read_at || Date.now()})); renderNotifications(); } catch {}
}

async function loadTasks() {
  try {
    const data = await api('/api/tasks');
    state.tasks = data.tasks || [];
    renderTasks();
    renderSupportTasks();
  } catch (error) {
    if (error.status !== 403) toast(errorMessage(error.message));
  }
}

function isTimedAction(action) { return ['visit', 'scroll', 'feedback', 'watch'].includes(action); }

function renderActionPicker() {
  const host = $('taskActions');
  if (!host) return;
  if (!state.selectedActions.length) {
    host.innerHTML = `<p class="empty">${t('parseFirst')}</p>`;
    $('taskTotal').textContent = money(0);
    return;
  }
  host.innerHTML = state.selectedActions.map((item, index) => `<div class="action-row">
    <label><input type="checkbox" data-action-select="${index}" ${item.selected ? 'checked' : ''}><span>${esc(actionLabel(item.action))}</span></label>
    <input type="number" data-action-price="${index}" min="0.01" max="100" step="0.01" value="${Number(item.rewardUsdc).toFixed(2)}" aria-label="${esc(t('actionPrice'))}">
    ${isTimedAction(item.action) ? `<input type="number" data-action-duration="${index}" min="5" max="600" step="1" value="${Number(item.durationSeconds)}" aria-label="${esc(t('actionSeconds'))}">` : '<span></span>'}
    <small>${isTimedAction(item.action) ? esc(t('timedActionHint')) : esc(t('socialActionHint'))}</small>
  </div>`).join('');
  host.querySelectorAll('[data-action-select]').forEach(input => input.addEventListener('change', () => { state.selectedActions[Number(input.dataset.actionSelect)].selected = input.checked; updateTaskTotal(); }));
  host.querySelectorAll('[data-action-price]').forEach(input => input.addEventListener('input', () => { state.selectedActions[Number(input.dataset.actionPrice)].rewardUsdc = Number(input.value) || 0; updateTaskTotal(); }));
  host.querySelectorAll('[data-action-duration]').forEach(input => input.addEventListener('input', () => { state.selectedActions[Number(input.dataset.actionDuration)].durationSeconds = Math.max(5, Math.min(600, Math.round(Number(input.value) || 30))); }));
  updateTaskTotal();
}

function updateTaskTotal() {
  const total = state.selectedActions.filter(item => item.selected).reduce((sum, item) => sum + (Number(item.rewardUsdc) || 0), 0);
  if ($('taskTotal')) $('taskTotal').textContent = money(total);
}

function renderTasks() {
  const host = $('taskList');
  $('taskEmpty').hidden = state.tasks.length > 0;
  if (!state.tasks.length) { host.innerHTML = ''; return; }
  host.innerHTML = state.tasks.map(task => `<article class="task-card">
    <div class="task-head"><span class="platform">${esc(platformLabel(task.platform))}</span><span class="reward">${money(task.reward_usdc)}</span></div>
    <h3>${esc(task.title)}</h3>
    <p>${esc(task.instructions)}</p>
    <div class="task-meta"><span>${esc(task.action_labels || actionLabel(task.action))}</span><span>${Number(task.duration_seconds)}s</span></div>
    <span class="badge">${task.verification_type === 'auto_timer' ? t('autoVerified') : t('proofReview')}</span>
    <button class="button primary" type="button" data-task="${esc(task.id)}" ${task.my_status === 'approved' ? 'disabled' : ''}>${task.my_status === 'approved' ? t('completed') : t('startTask')}</button>
  </article>`).join('');
  host.querySelectorAll('[data-task]').forEach(button => button.addEventListener('click', () => openTask(button.dataset.task)));
}

function renderSupportTasks() {
  const select = $('supportTask');
  select.innerHTML = `<option value="">${t('generalSupport')}</option>` + state.tasks.map(task => `<option value="${esc(task.id)}">${esc(task.title)}</option>`).join('');
}

async function openTask(taskId) {
  const task = state.tasks.find(item => item.id === taskId);
  if (!task) return;
  state.task = task;
  state.screenshotData = null;
  state.scrollMax = 0;
  try {
    const data = await api(`/api/tasks/${task.id}/start`, {method: 'POST'});
    state.submission = data.submission;
    state.linkOpenedAt = Number(data.submission.linkOpenedAt) || 0;
    state.startedAt = state.linkOpenedAt;
    state.elapsed = 0;
    state.duration = Math.max(1, Number(task.duration_seconds) || 30, ...(task.actions || []).map(item => Number(item.durationSeconds) || 0));
    renderTaskModal();
  } catch (error) {
    toast(errorMessage(error.message));
  }
}

async function markLinkOpened() {
  if (!state.submission || state.linkOpenedAt) return;
  try {
    const data = await api(`/api/submissions/${state.submission.id}/link-opened`, {method: 'POST'});
    state.linkOpenedAt = Number(data.linkOpenedAt) || Date.now();
    state.startedAt = state.linkOpenedAt;
    startTimer();
  } catch (error) {
    toast(errorMessage(error.message));
  }
}

function renderTaskModal() {
  const task = state.task;
  const actions = task.actions || [{action: task.action, rewardUsdc: task.reward_usdc, durationSeconds: task.duration_seconds}];
  const names = actions.map(item => item.action);
  const manual = task.verification_type === 'manual_proof';
  $('taskModal').hidden = false;
  $('modalPlatform').textContent = `${platformLabel(task.platform)} · ${task.action_labels || actionLabel(task.action)}`;
  $('modalTitle').textContent = task.title;
  $('modalInstructions').textContent = task.instructions;
  $('modalReward').textContent = money(task.reward_usdc);
  $('modalLink').href = task.url;
  $('modalActions').innerHTML = actions.map(item => `<div><span>${esc(actionLabel(item.action))}</span><strong>${money(item.rewardUsdc)}</strong></div>`).join('');
  $('proofWrap').hidden = !names.some(action => ['feedback', 'comment'].includes(action)) && !manual;
  $('screenshotWrap').hidden = !manual;
  $('proofText').value = '';
  $('proofScreenshot').value = '';
  $('timerBox').hidden = !(state.duration > 0);
  $('modalFine').textContent = manual ? t('modalManualFine') : t('modalAutoFine');
  $('submitTask').disabled = false;
  startTimer();
}

function updateSubmitState() {
  const task = state.task;
  if (!task) return;
  const actions = task.actions || [{action: task.action, durationSeconds: task.duration_seconds}];
  const needsTimer = state.duration > 0;
  const ready = Boolean(state.linkOpenedAt) && (!needsTimer || state.elapsed >= state.duration);
  if ($('submitTask')) $('submitTask').disabled = !ready;
}

function startTimer() {
  clearInterval(state.timer);
  if (!state.linkOpenedAt) {
    state.elapsed = 0;
    if ($('timerText')) $('timerText').textContent = t('openLinkToStart');
    if ($('timerFill')) $('timerFill').style.width = '0%';
    updateSubmitState();
    return;
  }
  const tick = () => {
    state.elapsed = Math.max(0, Math.floor((Date.now() - state.startedAt) / 1000));
    const remaining = Math.max(0, state.duration - state.elapsed);
    $('timerText').textContent = remaining ? t('secondsLeft', {seconds: remaining}) : t('timeComplete');
    $('timerFill').style.width = `${Math.min(100, (state.elapsed / state.duration) * 100)}%`;
    updateSubmitState();
  };
  tick();
  state.timer = setInterval(tick, 500);
}

function closeTaskModal() {
  clearInterval(state.timer);
  $('taskModal').hidden = true;
  state.task = null;
  state.submission = null;
  state.linkOpenedAt = 0;
  state.screenshotData = null;
}

async function submitTask() {
  if (!state.task || !state.submission) return;
  if (!state.linkOpenedAt) { toast(t('openLinkFirst')); return; }
  const task = state.task;
  const elapsed = Math.max(state.elapsed, Math.floor((Date.now() - state.startedAt) / 1000));
  const manual = task.verification_type === 'manual_proof';
  if (manual && !state.screenshotData && !$('proofText').value.trim()) {
    toast(t('uploadProof'));
    return;
  }
  $('submitTask').disabled = true;
  try {
    const data = await api(`/api/submissions/${state.submission.id}/submit`, {
      method: 'POST',
      body: {
        elapsedSeconds: elapsed,
        scrollPercent: state.scrollMax,
        proofText: $('proofText').value,
        screenshotData: state.screenshotData
      }
    });
    state.balance = data.balance;
    $('headerBalance').textContent = money(data.balance);
    if (data.submission.status === 'approved') toast(t('proofApproved', {amount: money(task.reward_usdc)}));
    else if (data.submission.status === 'pending') toast(t('proofPending'));
    else toast(t('proofRejected', {note: localizeNote(data.submission.note) || t('reviewRequired')}));
    closeTaskModal();
    await loadTasks();
    await loadWallet();
  } catch (error) {
    toast(errorMessage(error.message));
    $('submitTask').disabled = false;
  }
}

function compressScreenshot(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const max = 1200;
        const scale = Math.min(1, max / Math.max(image.width, image.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(image.width * scale);
        canvas.height = Math.round(image.height * scale);
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      image.onerror = reject;
      image.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function recallWebWalletAddress() {
  try {
    const fromUrl = new URLSearchParams(location.search).get('walletAddress');
    const stored = localStorage.getItem('jamd.webWalletPublicAddress');
    const saved = state.me?.walletAddress || '';
    const address = String(fromUrl || saved || stored || '').trim();
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address) && $('withdrawAddress') && !$('withdrawAddress').value) {
      $('withdrawAddress').value = address;
      $('withdrawNetwork').value = 'solana';
    }
  } catch {}
}

async function loadWallet() {
  recallWebWalletAddress();
  try {
    const data = await api('/api/wallet');
    state.wallet = data;
    state.balance = data.balance;
    $('walletBalance').textContent = money(data.balance);
    $('headerBalance').textContent = money(data.balance);
    $('payoutState').textContent = data.payoutsEnabled ? t('withdrawalsAvailable') : t('testLedgerPayoutsDisabled');
    const ledger = data.ledger || [];
    $('ledgerList').innerHTML = ledger.length ? ledger.map(row => `<div class="row"><div><strong>${esc(ledgerLabel(row.kind))}</strong><small>${new Date(row.created_at).toLocaleString()}</small></div><span>${Number(row.amount) >= 0 ? '+' : ''}${Number(row.amount).toFixed(2)} USDC</span></div>`).join('') : `<p class="empty">${t('noLedger')}</p>`;
    const withdrawals = data.withdrawals || [];
    $('withdrawalList').innerHTML = withdrawals.length ? withdrawals.map(row => `<div class="row"><div><strong>${esc(statusLabel(row.status))}</strong><small>${esc(t(row.network))} · ${esc(row.address)}</small></div><span>${Number(row.amount).toFixed(2)} USDC</span></div>`).join('') : `<p class="empty">${t('noWithdrawals')}</p>`;
  } catch (error) {
    if (error.status !== 403) toast(errorMessage(error.message));
  }
}

async function loadTickets() {
  try {
    const [data, submissions] = await Promise.all([api('/api/tickets'), api('/api/submissions')]);
    state.tickets = data.tickets || [];
    state.submissions = submissions.submissions || [];
    $('ticketList').innerHTML = state.tickets.length ? state.tickets.map(ticket => `<div class="row"><div><strong>${esc(statusLabel(ticket.status))}</strong><small>${esc(ticket.message)}</small></div><span>${new Date(ticket.created_at).toLocaleDateString()}</span></div>`).join('') : `<p class="empty">${t('noTickets')}</p>`;
    $('supportSubmission').innerHTML = `<option value="">${t('noProofSelected')}</option>` + state.submissions.filter(item => ['pending', 'rejected'].includes(item.status)).map(item => `<option value="${esc(item.id)}">${esc(item.title)} · ${esc(statusLabel(item.status))}</option>`).join('');
  } catch {}
}

async function loadAdmin() {
  if (!state.isOwner) return;
  try {
    state.admin = await api('/api/admin');
    renderAdmin();
  } catch (error) {
    toast(errorMessage(error.message));
  }
}

function renderAdmin() {
  const admin = state.admin;
  if (!admin) return;
  if (admin.budget && $('ownerBudget')) $('ownerBudget').textContent = t('ownerBudget', {reserved: Number(admin.budget.reserved).toFixed(2), total: Number(admin.budget.total).toFixed(2), available: Number(admin.budget.available).toFixed(2)});
  const stats = admin.stats || {};
  if ($('ownerStats')) {
    $('ownerStats').innerHTML = [
      {label: t('statLogins'), value: Number(stats.totalLogins || 0), note: t('statLoginsToday', {count: Number(stats.loginsToday || 0)})},
      {label: t('statOnline'), value: Number(stats.activeUsers || 0), note: t('statUniqueHint')},
      {label: t('statUsers'), value: Number(stats.totalUsers || 0), note: t('statTasks', {count: Number(stats.totalTasks || 0)})},
      {label: t('statPaid'), value: money(stats.paidRewardsUsdc || 0), note: t('statPayments', {count: Number(stats.paidRewardsCount || 0)})}
    ].map(item => `<div class="owner-stat"><span>${esc(item.label)}</span><strong>${esc(String(item.value))}</strong><small>${esc(item.note)}</small></div>`).join('');
  }
  if ($('ownerHistory')) {
    const history = admin.history || [];
    $('ownerHistoryCount').textContent = t('historyCount', {count: history.length});
    const typeKey = {login: 'historyLogin', task_created: 'historyTaskCreated', proof: 'historyProof', task_paid: 'historyTaskPaid', vault_deposit: 'historyVaultDeposit', withdrawal: 'historyWithdrawal', support: 'historySupport'};
    $('ownerHistory').innerHTML = history.length ? history.map(item => `<div class="row history-row"><div><strong><span class="history-type">${esc(t(typeKey[item.type] || 'historyOther'))}</span>${item.amount ? esc(money(item.amount)) : ''}</strong><small>${esc(item.email || '')} · ${new Date(item.at).toLocaleString()}</small><p>${esc(item.description || '')}</p></div></div>`).join('') : `<p class="empty">${t('noHistory')}</p>`;
  }
  if (admin.vault && $('vaultAvailable')) {
    state.vault = admin.vault;
    $('vaultAvailable').textContent = money(admin.vault.available);
    $('vaultMeta').textContent = t('vaultMeta', {total: Number(admin.vault.total).toFixed(2), deposited: Number(admin.vault.deposited).toFixed(2), reserved: Number(admin.vault.reserved).toFixed(2)}) + (admin.vault.treasuryAddress ? ' · ' + admin.vault.treasuryAddress.slice(0,4) + '…' + admin.vault.treasuryAddress.slice(-4) : '');
    $('vaultHistory').innerHTML = admin.vault.deposits?.length ? admin.vault.deposits.map(item => `<div class="row"><div><strong>${money(item.amount)}</strong><small>${esc(item.note || t('depositTest'))} · ${new Date(item.created_at).toLocaleString()}</small></div><span>${t('confirmed')}</span></div>`).join('') : `<p class="empty">${t('noDeposits')}</p>`;
  }
  $('pendingSubmissions').innerHTML = admin.pendingSubmissions.length ? admin.pendingSubmissions.map(item => `<div class="row"><div><strong>${esc(item.email)} · ${esc(item.title)}</strong><small>${esc(localizeNote(item.note))} · ${new Date(item.submitted_at).toLocaleString()}</small>${item.screenshot_path ? `<a href="${API_BASE}?path=${encodeURIComponent(`/api/admin/uploads/${item.screenshot_path}`)}" target="_blank" rel="noopener">${t('viewProof')}</a>` : ''}</div><div class="row-actions"><button class="button small primary" data-review="${esc(item.id)}" data-status="approved" type="button">${t('approve')}</button><button class="button small danger" data-review="${esc(item.id)}" data-status="rejected" type="button">${t('reject')}</button></div></div>`).join('') : `<p class="empty">${t('noProofs')}</p>`;
  $('pendingWithdrawals').innerHTML = admin.withdrawals.length ? admin.withdrawals.map(item => `<div class="row"><div><strong>${esc(item.email)} · ${Number(item.amount).toFixed(2)} USDC</strong><small>${esc(t(item.network))} · ${esc(item.address)}</small></div><div class="row-actions"><button class="button small primary" data-withdraw="${esc(item.id)}" data-status="approved" type="button">${t('approve')}</button><button class="button small danger" data-withdraw="${esc(item.id)}" data-status="rejected" type="button">${t('reject')}</button></div></div>`).join('') : `<p class="empty">${t('noPendingWithdrawals')}</p>`;
  $('ticketAdmin').innerHTML = admin.tickets.length ? admin.tickets.map(item => `<div class="row"><div><strong>${esc(item.email)}</strong><small>${esc(item.message)}</small>${item.screenshot_path ? `<a href="${API_BASE}?path=${encodeURIComponent(`/api/admin/uploads/${item.screenshot_path}`)}" target="_blank" rel="noopener">${t('viewScreenshot')}</a>` : ''}</div><span>${esc(statusLabel(item.status))}</span></div>`).join('') : `<p class="empty">${t('noTickets')}</p>`;
  $('ownerTasks').innerHTML = admin.tasks.length ? admin.tasks.map(task => `<div class="row"><div><strong>${esc(task.title)}</strong><small>${esc(task.action_labels || actionLabel(task.action))} · ${Number(task.reward_usdc).toFixed(2)} USDC · ${esc(statusLabel(task.status))}</small></div><button class="button small ghost" data-close-task="${esc(task.id)}" type="button">${t('close')}</button></div>`).join('') : `<p class="empty">${t('noOwnerTasks')}</p>`;
  document.querySelectorAll('[data-review]').forEach(button => button.addEventListener('click', () => reviewSubmission(button.dataset.review, button.dataset.status)));
  document.querySelectorAll('[data-withdraw]').forEach(button => button.addEventListener('click', () => reviewWithdrawal(button.dataset.withdraw, button.dataset.status)));
  document.querySelectorAll('[data-close-task]').forEach(button => button.addEventListener('click', () => closeTask(button.dataset.closeTask)));
}

async function depositVault(event) {
  event.preventDefault();
  try {
    const data = await api('/api/owner/vault/fund', {method: 'POST', body: {amountUsdc: Number($('vaultAmount').value), note: 'Real USDC reserve for Rewards'}});
    toast(t('vaultDepositCreated', {amount: money(data.deposit.amount)}));
    await loadAdmin();
  } catch (error) { toast(errorMessage(error.message)); }
}

async function reviewSubmission(id, status) {
  try {
    await api(`/api/admin/submissions/${id}/review`, {method: 'POST', body: {status}});
    toast(status === 'approved' ? t('proofApprovedOwner') : t('proofRejectedOwner'));
    await loadAdmin();
    await loadWallet();
  } catch (error) { toast(errorMessage(error.message)); }
}

async function reviewWithdrawal(id, status) {
  try {
    await api(`/api/admin/withdrawals/${id}/review`, {method: 'POST', body: {status}});
    toast(status === 'approved' ? t('withdrawalApproved') : t('withdrawalRejected'));
    await loadAdmin();
    await loadWallet();
  } catch (error) { toast(errorMessage(error.message)); }
}

async function closeTask(id) {
  try {
    await api(`/api/admin/tasks/${id}/close`, {method: 'POST'});
    toast(t('taskClosed'));
    await loadAdmin();
  } catch (error) { toast(errorMessage(error.message)); }
}

async function parseOwnerLink() {
  const url = $('taskUrl').value.trim();
  const box = $('suggestions');
  box.hidden = true;
  if (!url) return;
  try {
    const data = await api(`/api/parse-link?url=${encodeURIComponent(url)}`);
    state.parsed = data.suggestion;
    const parsed = data.suggestion;
    state.selectedActions = parsed.actions.map(action => ({action, selected: false, rewardUsdc: 0.10, durationSeconds: 30}));
    renderActionPicker();
    $('taskTitle').value = parsed.titleSuggestion;
    $('taskInstructions').value = parsed.instructionsSuggestion;
    $('taskFeedback').value = parsed.feedback;
    box.innerHTML = `<span class="suggestion">${esc(platformLabel(parsed.platform))}</span><span class="suggestion">${parsed.isPost ? t('postDetected') : t('profileWebsite')}</span><span class="suggestion">${esc(parsed.actions.map(actionLabel).join(' · '))}</span>`;
    box.hidden = false;
  } catch (error) {
    box.innerHTML = `<span class="suggestion" style="border-color:rgba(251,113,133,.4);color:var(--red)">${esc(errorMessage(error.message))}</span>`;
    box.hidden = false;
  }
}

async function connectPhantom() {
  const provider = window.phantom?.solana || (window.solana?.isPhantom ? window.solana : null);
  if (!provider) { toast(t('phantomMissing')); return; }
  try {
    const result = await provider.connect();
    $('withdrawAddress').value = result.publicKey.toString();
    $('withdrawNetwork').value = 'solana';
    toast(t('phantomConnected'));
  } catch (error) { toast(t('phantomCancelled')); }
}

async function sendWithdrawCode() {
  if (!state.me?.email) { toast('Sign in with Google to receive the code.'); return; }
  try {
    await api('/api/custodial/request', {method: 'POST', body: {email: state.me.email}});
    toast('Code sent to ' + state.me.email + '.');
  } catch { toast('Could not send the code.'); }
}
async function submitWithdrawal(event) {
  event.preventDefault();
  try {
    const data = await api('/api/withdrawals', {method: 'POST', body: {
      amount: Number($('withdrawAmount').value),
      address: $('withdrawAddress').value,
      network: $('withdrawNetwork').value,
      code: $('withdrawCode').value
    }});
    toast(data.payoutsEnabled ? t('requestCreated') : t('withdrawalCreated'));
    $('withdrawForm').reset();
    await loadWallet();
  } catch (error) { toast(errorMessage(error.message)); }
}

async function submitSupport(event) {
  event.preventDefault();
  const file = $('supportScreenshot').files[0];
  try {
    const screenshotData = file ? await compressScreenshot(file) : null;
    const data = await api('/api/tickets', {method: 'POST', body: {
      taskId: $('supportTask').value || null,
      submissionId: $('supportSubmission').value || null,
      message: $('supportMessage').value,
      screenshotData
    }});
    toast(data.aiReview?.credited ? t('aiCredited') : t('supportSent'));
    $('supportForm').reset();
    await loadMe();
    await loadTickets();
    await loadWallet();
  } catch (error) { toast(errorMessage(error.message)); }
}

async function createTask(event) {
  event.preventDefault();
  const selected = state.selectedActions.filter(item => item.selected);
  if (!selected.length) { toast(t('selectAtLeastOne')); return; }
  try {
    const data = await api('/api/tasks', {method: 'POST', body: {
      url: $('taskUrl').value,
      actions: selected.map(item => ({action: item.action, rewardUsdc: Number(item.rewardUsdc), durationSeconds: Number(item.durationSeconds)})),
      title: $('taskTitle').value,
      instructions: $('taskInstructions').value,
      feedbackTemplate: $('taskFeedback').value
    }});
    toast(t('taskPublished', {title: data.task.title}));
    $('taskForm').reset();
    $('suggestions').hidden = true;
    state.selectedActions = [];
    renderActionPicker();
    await loadTasks();
    await loadAdmin();
  } catch (error) { toast(errorMessage(error.message)); }
}

function switchTab(tab) {
  state.activeTab = tab;
  document.querySelectorAll('.tab').forEach(button => button.classList.toggle('active', button.dataset.tab === tab));
  for (const name of ['tasks', 'wallet', 'alerts', 'support', 'owner']) {
    $(`${name}View`).hidden = name !== tab;
  }
  $('appTitle').textContent = t(`tab${tab.charAt(0).toUpperCase()}${tab.slice(1)}`);
  if (tab === 'wallet') loadWallet();
  if (tab === 'alerts') { loadNotifications(); markNotificationsRead(); }
  if (tab === 'support') loadTickets();
  if (tab === 'owner') loadAdmin();
}

function refreshLanguage() {
  applyTranslations();
  if (state.me) {
    renderAuth();
    renderTasks();
    renderSupportTasks();
    renderAdmin();
    loadWallet();
    loadTickets();
    $('appTitle').textContent = t(`tab${state.activeTab.charAt(0).toUpperCase()}${state.activeTab.slice(1)}`);
  } else {
    showWelcome();
  }
  if (state.config?.testMode) $('modeBadge').textContent = t('testMode');
}

document.addEventListener('DOMContentLoaded', () => {
  const languageSelect = $('languageSelect');
  let savedLanguage = 'en';
  try { savedLanguage = localStorage.getItem('rewardsLanguage') || 'en'; } catch {}
  languageSelect.value = savedLanguage === 'es' ? 'es' : 'en';
  setLanguage(languageSelect.value);
  applyTranslations();
  languageSelect.addEventListener('change', () => {
    setLanguage(languageSelect.value);
    refreshLanguage();
  });
  document.querySelectorAll('.tab').forEach(button => button.addEventListener('click', () => switchTab(button.dataset.tab)));
  $('devLoginForm').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      await api('/api/auth/dev', {method: 'POST', body: {email: $('devEmail').value}});
      await loadMe();
    } catch (error) { toast(errorMessage(error.message)); }
  });
  $('claimForm').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      await api('/api/owner/claim', {method: 'POST', body: {code: $('claimCode').value}});
      toast(t('ownerClaimed'));
      await loadMe();
    } catch (error) { toast(errorMessage(error.message)); }
  });
  $('closeTaskModal').addEventListener('click', closeTaskModal);
  $('modalLink').addEventListener('click', () => { if (!state.linkOpenedAt) void markLinkOpened(); });
  $('submitTask').addEventListener('click', submitTask);
  $('copyFeedback').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('taskFeedback').value || state.task?.feedback_template || ''); toast(t('copied')); }
    catch { toast(t('copyFailed')); }
  });
  $('proofScreenshot').addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) { state.screenshotData = null; return; }
    if (file.size > 8_000_000) { toast(t('screenshotTooLarge')); event.target.value = ''; return; }
    state.screenshotData = await compressScreenshot(file);
  });
  $('supportScreenshot').addEventListener('change', () => {});
  $('supportForm').addEventListener('submit', submitSupport);
  $('withdrawForm').addEventListener('submit', submitWithdrawal);
$('sendWithdrawCode').addEventListener('click', sendWithdrawCode);
  $('xProfileForm').addEventListener('submit', async event => {
    event.preventDefault();
    try {
      const data = await api('/api/profile/x', {method: 'POST', body: {username: $('xUsername').value}});
      state.me = data.user;
      toast(t('xSaved'));
    } catch (error) { toast(errorMessage(error.message)); }
  });
  $('connectPhantom').addEventListener('click', connectPhantom);
  $('taskForm').addEventListener('submit', createTask);
  $('mobileReturn')?.addEventListener('click', returnToApp);
  $('connectTelegram')?.addEventListener('click', connectTelegram);
  $('enablePush')?.addEventListener('click', enablePush);
  $('disablePush')?.addEventListener('click', disablePush);
  $('notificationPrefsForm')?.addEventListener('submit', saveNotificationPreferences);
  $('notifyWhatsappNumber')?.addEventListener('input', renderWhatsappCountry);
  $('refreshNotifications')?.addEventListener('click', () => loadNotifications(true));
  setInterval(() => { if (state.me && !document.hidden) loadNotifications(true); }, 60000);
  $('vaultForm').addEventListener('submit', depositVault);
  $('taskUrl').addEventListener('input', () => { clearTimeout(state.parseTimer); state.parseTimer = setTimeout(parseOwnerLink, 500); });
  $('refreshTasks').addEventListener('click', loadTasks);
  $('refreshAdmin').addEventListener('click', loadAdmin);
  window.addEventListener('scroll', () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    state.scrollMax = Math.max(state.scrollMax, max > 0 ? Math.round((window.scrollY / max) * 100) : 0);
  }, {passive: true});
  init();
});
