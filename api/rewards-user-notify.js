export const config = { runtime: 'edge' };

export default async function handler(request) {
  if (request.method !== 'POST') return Response.json({error: {code: 'method_not_allowed'}}, {status: 405});
  const secret = process.env.REWARDS_PROXY_SECRET || '';
  if (!secret || request.headers.get('x-rewards-internal-secret') !== secret) {
    return Response.json({error: {code: 'forbidden'}}, {status: 403});
  }
  const body = await request.text().then(text => { try { return JSON.parse(text); } catch { return {}; } });
  const chatId = String(body.chatId || '').trim();
  const text = String(body.text || '').trim();
  if (!/^-?\d{5,25}$/.test(chatId) || !text || text.length > 3500) {
    return Response.json({error: {code: 'invalid_telegram_message'}}, {status: 400});
  }
  const token = process.env.TELEGRAM_BOT_TOKEN || '';
  if (!token) return Response.json({error: {code: 'telegram_not_configured'}}, {status: 503});
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({chat_id: chatId, text, disable_web_page_preview: false}),
      signal: AbortSignal.timeout(12000)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.ok !== true) {
      return Response.json({error: {code: 'telegram_send_failed', status: response.status, description: payload.description || ''}}, {status: 502});
    }
    return Response.json({ok: true, messageId: payload.result?.message_id || null});
  } catch {
    return Response.json({error: {code: 'telegram_unavailable'}}, {status: 502});
  }
}
