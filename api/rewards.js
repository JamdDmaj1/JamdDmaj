import https from 'node:https';

export const config = {api: {bodyParser: false}};

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    request.on('data', chunk => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

export default async function handler(request, response) {
  const host = request.headers.host || 'www.jamddmaj.com';
  const url = new URL(request.url || '/', `https://${host}`);
  const origin = String(request.headers.origin || '');
  const nativeOrigin = ['https://localhost', 'capacitor://localhost', 'http://localhost'].includes(origin);
  if (nativeOrigin) {
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Access-Control-Allow-Headers', 'authorization,content-type');
    response.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    response.setHeader('Access-Control-Allow-Credentials', 'true');
    response.setHeader('Vary', 'Origin');
  }
  if ((request.method || 'GET') === 'OPTIONS') {
    response.statusCode = 204;
    response.end();
    return;
  }
  const suffix = String(url.searchParams.get('path') || '').replace(/^\/+/, '');
  const target = new URL(`https://157-230-54-133.sslip.io/rewards-api/${suffix}`);

  const headers = {};
  for (const [key, value] of Object.entries(request.headers)) {
    const lower = key.toLowerCase();
    if (['host', 'content-length', 'connection', 'transfer-encoding', 'expect'].includes(lower)) continue;
    if (Array.isArray(value)) headers[lower] = value.join(', ');
    else if (value !== undefined) headers[lower] = String(value);
  }
  const country = request.headers['x-vercel-ip-country'] || request.headers['cf-ipcountry'] || '';
  if (country) headers['x-rewards-country'] = String(country);
  headers['x-rewards-proxy'] = 'vercel';
  if (process.env.REWARDS_PROXY_SECRET) headers['x-rewards-proxy-secret'] = process.env.REWARDS_PROXY_SECRET;

  const method = request.method || 'GET';
  const body = ['GET', 'HEAD'].includes(method) ? null : await readBody(request);
  if (body) headers['content-length'] = String(body.length);

  let upstream;
  try {
    upstream = await new Promise((resolve, reject) => {
      const outgoing = https.request(target, {method, headers, timeout: 20000}, incoming => {
        const chunks = [];
        incoming.on('data', chunk => chunks.push(chunk));
        incoming.on('end', () => resolve({status: incoming.statusCode || 502, headers: incoming.headers, body: Buffer.concat(chunks)}));
        incoming.on('error', reject);
      });
      outgoing.on('timeout', () => outgoing.destroy(new Error('rewards_upstream_timeout')));
      outgoing.on('error', reject);
      if (body) outgoing.write(body);
      outgoing.end();
    });
  } catch (error) {
    response.statusCode = 502;
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({error: {code: 'rewards_upstream_unavailable', detail: String(error?.message || '').slice(0, 120)}}));
    return;
  }

  for (const [key, value] of Object.entries(upstream.headers)) {
    if (['connection', 'content-encoding', 'content-length', 'transfer-encoding'].includes(key.toLowerCase())) continue;
    if (value !== undefined) response.setHeader(key, value);
  }
  response.statusCode = upstream.status;
  response.setHeader('content-length', String(upstream.body.length));
  response.end(upstream.body);
}
