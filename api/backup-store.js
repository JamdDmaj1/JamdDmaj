import {redisRequest} from '../lib/server.js';

export const config = {runtime: 'edge'};

function authorized(request) {
  const secret = String(process.env.REWARDS_PROXY_SECRET || '').trim();
  return Boolean(secret) && request.headers.get('x-backup-secret') === secret;
}

export default async function handler(request) {
  if (!authorized(request)) return Response.json({error: {code: 'forbidden'}}, {status: 403});
  const url = new URL(request.url);
  if (request.method === 'GET') {
    const name = String(url.searchParams.get('name') || 'latest').trim();
    if (name !== 'latest' && !/^jamddmaj-[0-9TZ-]+$/.test(name)) return Response.json({error: {code: 'invalid_name'}}, {status: 400});
    const key = name === 'latest' ? 'jamd:backup:latest' : `jamd:backup:${name}`;
    try {
      const [value] = await redisRequest('pipeline', [['GET', key]]);
      const data = value?.result;
      if (!data) return Response.json({error: {code: 'not_found'}}, {status: 404});
      return Response.json({ok: true, name, data});
    } catch {
      return Response.json({error: {code: 'backup_store_unavailable'}}, {status: 503});
    }
  }
  if (request.method !== 'POST') return Response.json({error: {code: 'method_not_allowed'}}, {status: 405});
  let body;
  try { body = await request.json(); } catch { return Response.json({error: {code: 'invalid_body'}}, {status: 400}); }
  const name = String(body.name || '').trim();
  const data = String(body.data || '').trim();
  if (!/^jamddmaj-[0-9TZ-]+$/.test(name) || data.length < 100 || data.length > 2_000_000 || !/^[A-Za-z0-9+/=]+$/.test(data)) {
    return Response.json({error: {code: 'invalid_backup'}}, {status: 400});
  }
  const at = new Date().toISOString();
  const ttl = 30 * 24 * 60 * 60;
  try {
    await redisRequest('pipeline', [
      ['SET', `jamd:backup:${name}`, data],
      ['EXPIRE', `jamd:backup:${name}`, ttl],
      ['SET', 'jamd:backup:latest', JSON.stringify({name, at, size: data.length})],
      ['EXPIRE', 'jamd:backup:latest', ttl]
    ]);
    return Response.json({ok: true, name, size: data.length, at});
  } catch {
    return Response.json({error: {code: 'backup_store_unavailable'}}, {status: 503});
  }
}
