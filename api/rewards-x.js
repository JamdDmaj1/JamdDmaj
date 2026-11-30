export const config = { runtime: 'edge' };

let cachedToken = null;
let cachedUntil = 0;
let tokenError = '';

async function bearerToken() {
  if (cachedToken && Date.now() < cachedUntil) return cachedToken;
  const clientId = String(process.env.X_CLIENT_ID || '').trim();
  const clientSecret = String(process.env.X_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) { tokenError = `X credentials missing (id ${clientId.length}, secret ${clientSecret.length})`; return ''; }
  const basic = btoa(`${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`);
  const tokenUrl = 'https://api.x.com/2/oauth2/token';
  const form = new URLSearchParams({grant_type: 'client_credentials', client_type: 'confidential', scope: 'tweet.read users.read', client_id: clientId, client_secret: clientSecret});
  let response = await fetch(tokenUrl, {
    method: 'POST',
    headers: {Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded'},
    body: form.toString(),
    signal: AbortSignal.timeout(12000)
  });
  let detail = response.ok ? '' : (await response.text().catch(() => '')).slice(0, 220);
  if (!response.ok) {
    const fallback = new URLSearchParams({grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret, client_type: 'confidential', scope: 'tweet.read users.read'});
    response = await fetch(tokenUrl, {
      method: 'POST',
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: fallback.toString(),
      signal: AbortSignal.timeout(12000)
    });
    detail = response.ok ? '' : (await response.text().catch(() => '')).slice(0, 220);
  }
  if (!response.ok) { tokenError = `X token HTTP ${response.status} (id ${clientId.length}, secret ${clientSecret.length}): ${detail}`; return ''; }
  const payload = await response.json().catch(() => ({}));
  if (!payload.access_token) { tokenError = 'X token response had no access_token'; return ''; }
  cachedToken = payload.access_token;
  cachedUntil = Date.now() + Math.max(60, Number(payload.expires_in || 3600) - 60) * 1000;
  return cachedToken;
}

async function xGet(path, token) {
  const response = await fetch(`https://api.x.com/2${path}`, {
    headers: {Authorization: `Bearer ${token}`, Accept: 'application/json'},
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) return {error: response.status, body: await response.text().catch(() => '')};
  return response.json().catch(() => ({error: 'invalid_json'}));
}

export default async function handler(request) {
  if (request.method !== 'POST') return Response.json({error: {code: 'method_not_allowed'}}, {status: 405});
  const secret = process.env.REWARDS_PROXY_SECRET || '';
  if (!secret || request.headers.get('x-rewards-internal-secret') !== secret) {
    return Response.json({error: {code: 'forbidden'}}, {status: 403});
  }
  const body = await request.text().then(text => { try { return JSON.parse(text); } catch { return {}; } });
  const action = String(body.action || '');
  const tweetId = String(body.tweetId || '');
  const username = String(body.username || '').replace(/^@/, '');
  if (!['like', 'repost', 'comment'].includes(action) || !/^\d{5,25}$/.test(tweetId) || !/^[A-Za-z0-9_]{1,15}$/.test(username)) {
    return Response.json({status: 'uncertain', confidence: 0, reason: 'X verification input is invalid.'});
  }
  const token = await bearerToken().catch(() => '');
  if (!token) return Response.json({status: 'uncertain', confidence: 0, reason: tokenError || 'X API credentials are not available.'});

  const lookup = await xGet(`/users/by/username/${encodeURIComponent(username)}?user.fields=username`, token);
  if (lookup.error) return Response.json({status: 'uncertain', confidence: 0, reason: `X API lookup failed (${lookup.error}).`});
  const userId = lookup?.data?.id;
  if (!userId) return Response.json({status: 'rejected', confidence: 0.8, reason: 'X username was not found.'});

  if (action === 'like') {
    const result = await xGet(`/tweets/${tweetId}/liking_users?max_results=100&user.fields=username`, token);
    if (result.error) return Response.json({status: 'uncertain', confidence: 0, reason: `X like lookup failed (${result.error}).`});
    const found = (result.data || []).some(item => String(item.id) === String(userId));
    return Response.json({status: found ? 'approved' : 'rejected', confidence: found ? 0.9 : 0.7, reason: found ? 'Like is visible in X API.' : 'User is not in the liking users list.'});
  }
  if (action === 'comment') {
    const query = `conversation_id:${tweetId} from:${username}`;
    const result = await xGet(`/tweets/search/recent?query=${encodeURIComponent(query)}&max_results=100&tweet.fields=author_id`, token);
    if (result.error) return Response.json({status: 'uncertain', confidence: 0, reason: `X comment lookup failed (${result.error}).`});
    const found = (result.data || []).some(item => String(item.author_id) === String(userId));
    return Response.json({status: found ? 'approved' : 'rejected', confidence: found ? 0.9 : 0.65, reason: found ? 'Reply is visible in X API.' : 'No recent reply from this user was found.'});
  }
  const result = await xGet(`/tweets/${tweetId}/retweeted_by?max_results=100&user.fields=username`, token);
  if (result.error) return Response.json({status: 'uncertain', confidence: 0, reason: `X repost lookup failed (${result.error}).`});
  const found = (result.data || []).some(item => String(item.id) === String(userId));
  return Response.json({status: found ? 'approved' : 'rejected', confidence: found ? 0.9 : 0.65, reason: found ? 'Repost is visible in X API.' : 'User is not in the repost list.'});
}
