export const config = { runtime: 'edge' };

export default async function handler(request) {
  const secret = process.env.REWARDS_PROXY_SECRET || '';
  if (!secret || request.headers.get('x-rewards-internal-secret') !== secret) {
    return Response.json({error: {code: 'forbidden'}}, {status: 403});
  }
  const token = process.env.TELEGRAM_BOT_TOKEN || '';
  if (!token) return Response.json({error: {code: 'telegram_not_configured'}}, {status: 503});
  const call = async method => {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {signal: AbortSignal.timeout(12000)});
    return response.json().catch(() => null);
  };
  const me = await call('getMe');
  const webhook = await call('getWebhookInfo');
  if (new URL(request.url).searchParams.get('setup') === '1') {
    const hookSecret = String(process.env.JAMDDMAJ_CRON_SECRET || '').trim();
    if (!hookSecret) return Response.json({error: {code: 'webhook_secret_missing'}}, {status: 503});
    const form = new URLSearchParams({
      url: 'https://www.jamddmaj.com/api/telegram',
      secret_token: hookSecret,
      allowed_updates: JSON.stringify(['message', 'channel_post', 'edited_message'])
    });
    const response = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: 'POST',
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: form.toString(),
      signal: AbortSignal.timeout(12000)
    });
    const payload = await response.json().catch(() => null);
    return Response.json({ok: Boolean(payload?.ok), bot: me?.result?.username || null, webhook: payload?.description || null});
  }
  return Response.json({
    ok: true,
    bot: me?.result?.username || null,
    webhook: webhook?.result?.url || null,
    pendingUpdates: webhook?.result?.pending_update_count ?? null,
    lastError: webhook?.result?.last_error_message || null
  });
}
