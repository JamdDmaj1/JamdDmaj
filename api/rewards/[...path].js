export const config = { runtime: 'edge' };

export default async function handler(request) {
  const url = new URL(request.url);
  const prefix = '/api/rewards';
  if (!url.pathname.startsWith(prefix)) {
    return Response.json({error: {code: 'not_found'}}, {status: 404});
  }
  const suffix = url.pathname.slice(prefix.length).replace(/^\/+/, '');
  const targetUrl = new URL(`https://157.230.54.133/rewards-api/${suffix}`);
  targetUrl.search = url.search;

  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.delete('content-length');
  const country = request.headers.get('x-vercel-ip-country') || request.headers.get('cf-ipcountry') || '';
  if (country) headers.set('x-rewards-country', country);
  headers.set('x-rewards-proxy', 'vercel');

  const method = request.method;
  const body = ['GET', 'HEAD'].includes(method) ? undefined : await request.text();
  let upstream;
  try {
    upstream = await fetch(targetUrl, {
      method,
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(25000)
    });
  } catch (error) {
    return Response.json({error: {code: 'rewards_upstream_unavailable'}}, {status: 502});
  }

  const responseHeaders = new Headers();
  for (const [key, value] of upstream.headers.entries()) {
    if (['connection', 'content-encoding', 'content-length', 'transfer-encoding'].includes(key.toLowerCase())) continue;
    responseHeaders.set(key, value);
  }
  const cookies = typeof upstream.headers.getSetCookie === 'function' ? upstream.headers.getSetCookie() : [];
  if (cookies.length) {
    responseHeaders.delete('set-cookie');
    for (const cookie of cookies) responseHeaders.append('set-cookie', cookie);
  }
  return new Response(upstream.body, {status: upstream.status, headers: responseHeaders});
}
