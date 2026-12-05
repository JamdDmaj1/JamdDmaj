export const config = { runtime: 'edge' };

export default async function handler(request) {
  if (request.method !== 'POST') return Response.json({error: {code: 'method_not_allowed'}}, {status: 405});
  const secret = process.env.LIVE_NOTIFY_SECRET || '';
  if (!secret || request.headers.get('x-live-notify-secret') !== secret) {
    return Response.json({error: {code: 'forbidden'}}, {status: 403});
  }
  const body = await request.json().catch(() => ({}));
  const text = String(body.text || '').trim().slice(0, 3500);
  if (!text) return Response.json({error: {code: 'message_required'}}, {status: 400});
  const token = process.env.TELEGRAM_BOT_TOKEN || '';
  const chatId = process.env.TELEGRAM_AUTOTRADES_CHAT_ID || process.env.TELEGRAM_CHAT_ID || '';
  const requestedThread = Number(body.threadId) || 0;
  const degenThread = 2781;
  const threadId = requestedThread === degenThread ? degenThread : Number(process.env.TELEGRAM_AUTOTRADES_THREAD_ID || process.env.TELEGRAM_SIGNAL_THREAD_ID || 0) || null;
  if (!token || !chatId) return Response.json({error: {code: 'telegram_not_configured'}}, {status: 503});
  const upstream = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({chat_id: chatId, ...(threadId ? {message_thread_id: threadId} : {}), text: text.slice(0, 4000)}),
    signal: AbortSignal.timeout(12000)
  });
  const payload = await upstream.json().catch(() => ({}));
  if (!upstream.ok || payload.ok !== true) {
    return Response.json({error: {code: 'telegram_send_failed', status: upstream.status, detail: String(payload?.description || '').slice(0, 200)}}, {status: 502});
  }
  return Response.json({ok: true, messageId: payload?.result?.message_id || null});
}
