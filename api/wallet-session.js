import {authenticateTrial} from '../lib/web-trial-session.js';

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return [...new Uint8Array(signature)].map(value => value.toString(16).padStart(2, '0')).join('');
}
import {readGoogleSyncProfile} from './account.js';

function trialToken(request) {
  const header = String(request.headers.authorization || '');
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  const cookies = String(request.headers.cookie || '').split(';').map(value => value.trim());
  const row = cookies.find(value => value.startsWith('__Host-jamd-access='));
  return row ? row.slice('__Host-jamd-access='.length) : '';
}

export default async function handler(request, response) {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (request.method !== 'POST') {
    response.statusCode = 405;
    response.end(JSON.stringify({ok: false, error: 'method'}));
    return;
  }
  const token = trialToken(request);
  if (!/^[a-f0-9]{64}$/.test(token)) {
    response.statusCode = 401;
    response.end(JSON.stringify({ok: false, error: 'trial_login_required'}));
    return;
  }
  const secret = String(process.env.JAMDDMAJ_ACCOUNT_SECRET || '').trim();
  const proxySecret = String(process.env.REWARDS_PROXY_SECRET || '').trim();
  if (!secret || !proxySecret) {
    response.statusCode = 503;
    response.end(JSON.stringify({ok: false, error: 'wallet_session_unavailable'}));
    return;
  }
  try {
    const trialRequest = new Request('https://www.jamddmaj.com/api/account-session', {
      headers: {Authorization: `Bearer ${token}`}
    });
    const owner = await authenticateTrial(trialRequest);
    const profile = await readGoogleSyncProfile(owner, secret);
    if (!profile?.linked || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email || '')) {
      response.statusCode = 401;
      response.end(JSON.stringify({ok: false, error: 'google_profile_required'}));
      return;
    }
    const bridgeSignature = await hmacHex(proxySecret, profile.email);
    const upstream = await fetch('https://157-230-54-133.sslip.io/rewards-api/api/auth/bridge', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-rewards-proxy-secret': proxySecret,
        'x-wallet-bridge-signature': bridgeSignature
      },
      body: JSON.stringify({email: profile.email, name: profile.name || '', picture: profile.picture || ''}),
      signal: AbortSignal.timeout(15000)
    });
    const text = await upstream.text();
    response.statusCode = upstream.status;
    response.end(text);
  } catch (error) {
    response.statusCode = Number(error?.status) || 401;
    response.end(JSON.stringify({ok: false, error: 'wallet_session_unavailable'}));
  }
}
