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
  const suffix = String(url.searchParams.get('path') || '').replace(/^\/+/, '');
  const target = new URL(`https://157-230-54-133.sslip.io/rewards-api/${suffix}`);

  const headers = new Headers();
  for (const [key, value] of Object.entries(request.headers)) {
    if (['host', 'content-length', 'connection', 'transfer-encoding'].includes(key.toLowerCase())) continue;
    if (Array.isArray(value)) headers.set(key, value.join(', '));
    else if (value !== undefined) headers.set(key, String(value));
  }
  const country = request.headers['x-vercel-ip-country'] || request.headers['cf-ipcountry'] || '';
  if (country) headers.set('x-rewards-country', String(country));
  headers.set('x-rewards-proxy', 'vercel');
  if (process.env.REWARDS_PROXY_SECRET) headers.set('x-rewards-proxy-secret', process.env.REWARDS_PROXY_SECRET);

  const method = request.method || 'GET';
  const body = ['GET', 'HEAD'].includes(method) ? undefined : await readBody(request);
  if (body !== undefined) headers.set('content-length', String(body.length));

  let upstream;
  try {
    upstream = await fetch(target, {method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(20000)});
  } catch {
    response.statusCode = 502;
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({error: {code: 'rewards_upstream_unavailable'}}));
    return;
  }

  for (const [key, value] of upstream.headers.entries()) {
    if (['connection', 'content-encoding', 'content-length', 'transfer-encoding'].includes(key.toLowerCase())) continue;
    response.setHeader(key, value);
  }
  if (typeof upstream.headers.getSetCookie === 'function') {
    const cookies = upstream.headers.getSetCookie();
    if (cookies.length) response.setHeader('set-cookie', cookies);
  }

  const payload = Buffer.from(await upstream.arrayBuffer());
  const status = upstream.status >= 200 && upstream.status <= 599 ? upstream.status : 200;
  response.statusCode = status;
  response.setHeader('content-length', String(payload.length));
  response.end(payload);
}
