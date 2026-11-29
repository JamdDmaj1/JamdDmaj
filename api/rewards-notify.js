export const config = { runtime: 'edge' };

function dataUrlImage(value) {
  const match = String(value || '').match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const buffer = Uint8Array.from(atob(match[2]), char => char.charCodeAt(0));
  if (!buffer.length || buffer.length > 4_500_000) return null;
  return {type: match[1], buffer};
}

export default async function handler(request) {
  if (request.method !== 'POST') return Response.json({error: {code: 'method_not_allowed'}}, {status: 405});
  const secret = process.env.REWARDS_PROXY_SECRET || '';
  if (!secret || request.headers.get('x-rewards-internal-secret') !== secret) {
    return Response.json({error: {code: 'forbidden'}}, {status: 403});
  }
  const body = await request.json().catch(() => ({}));
  const text = String(body.text || '').trim().slice(0, 3500);
  if (!text) return Response.json({error: {code: 'message_required'}}, {status: 400});
  const token = process.env.TELEGRAM_BOT_TOKEN || '';
  const defaultChatId = process.env.TELEGRAM_CHAT_ID || '';
  const supportChatId = process.env.REWARDS_SUPPORT_CHAT_ID || defaultChatId;
  const chatId = body.support ? supportChatId : defaultChatId;
  if (!token || !chatId) return Response.json({error: {code: 'telegram_not_configured'}}, {status: 503});
  const threadId = body.support
    ? String(process.env.REWARDS_SUPPORT_THREAD_ID || '').trim()
    : String(body.threadId || '').trim();
  const formatted = text.startsWith("Jamd's Rewards") ? text : `Jamd's Rewards: ${text}`;
  const image = dataUrlImage(body.imageDataUrl);
  let upstream;
  if (image) {
    const form = new FormData();
    form.set('chat_id', chatId);
    if (threadId) form.set('message_thread_id', threadId);
    form.set('caption', formatted.slice(0, 1024));
    form.set('photo', new Blob([image.buffer], {type: image.type}), 'rewards-proof.jpg');
    upstream = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
      method: 'POST', body: form, signal: AbortSignal.timeout(20000)
    });
  } else {
    const payload = {chat_id: chatId, text: formatted.slice(0, 4000)};
    if (threadId) payload.message_thread_id = threadId;
    upstream = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000)
    });
  }
  const payload = await upstream.json().catch(() => ({}));
  if (!upstream.ok || payload.ok !== true) {
    return Response.json({
      error: {
        code: 'telegram_send_failed',
        status: upstream.status,
        detail: String(payload?.description || '').slice(0, 200)
      }
    }, {status: 502});
  }
  return Response.json({ok: true, messageId: payload?.result?.message_id || null});
}
