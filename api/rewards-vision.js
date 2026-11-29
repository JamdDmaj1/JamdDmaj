export const config = { runtime: 'edge' };

const SYSTEM = `You review proof screenshots for a rewards task. Return ONLY valid JSON:
{"verdict":"approve"|"reject"|"uncertain","confidence":0.0,"reason":"short reason"}
Approve only when the screenshot visibly supports the requested action. Do not approve claims alone. Use uncertain for cropped, ambiguous, recycled or unrelated images. Reject only when the image clearly disproves the action. Confidence 0..1.`;

export default async function handler(request) {
  if (request.method !== 'POST') return Response.json({error: {code: 'method_not_allowed'}}, {status: 405});
  const secret = process.env.REWARDS_PROXY_SECRET || '';
  if (!secret || request.headers.get('x-rewards-internal-secret') !== secret) {
    return Response.json({error: {code: 'forbidden'}}, {status: 403});
  }
  const rawBody = await request.text().catch(() => '');
  let body = {};
  try { body = rawBody ? JSON.parse(rawBody) : {}; } catch {}
  const imageDataUrl = String(body.imageDataUrl || '');
  if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(imageDataUrl) || imageDataUrl.length > 3_500_000) {
    return Response.json({error: {code: 'invalid_image', debug: {type: typeof body.imageDataUrl, length: imageDataUrl.length, keys: Object.keys(body)}}}, {status: 400});
  }
  const apiKey = process.env.OPENROUTER_API_KEY || '';
  if (!apiKey) return Response.json({error: {code: 'vision_not_configured'}}, {status: 503});
  const task = body.task || {};
  const submission = body.submission || {};
  const userText = [
    `Task: ${String(task.title || '').slice(0, 200)}`,
    `Platform: ${String(task.platform || '').slice(0, 40)}`,
    `Action: ${String(task.action || '').slice(0, 40)}`,
    `Instructions: ${String(task.instructions || '').slice(0, 600)}`,
    `Proof text: ${String(submission.proof_text || '').slice(0, 1000) || '(none)'}`,
    'Review the attached screenshot strictly.'
  ].join('\n');
  let upstream;
  try {
    upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      'HTTP-Referer': 'https://www.jamddmaj.com',
      'X-Title': "Jamd's Rewards"
    },
    body: JSON.stringify({
      model: process.env.REWARDS_VISION_MODEL || 'nvidia/nemotron-3.5-super-vl:free',
      temperature: 0,
      max_tokens: 300,
      messages: [
        {role: 'system', content: SYSTEM},
        {role: 'user', content: [{type: 'text', text: userText}, {type: 'image_url', image_url: {url: imageDataUrl}}]}
      ]
    }),
      signal: AbortSignal.timeout(15000)
    });
  } catch (error) {
    console.error('REWARDS_VISION_FETCH_FAILED', error.message);
    return Response.json({error: {code: 'vision_timeout', detail: error.message.slice(0, 160)}}, {status: 504});
  }
  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => '');
    console.error('REWARDS_VISION_UPSTREAM_FAILED', upstream.status, detail.slice(0, 300));
    return Response.json({error: {code: 'vision_provider_failed', status: upstream.status, detail: detail.slice(0, 300)}}, {status: 502});
  }
  const payload = await upstream.json().catch(() => null);
  const text = payload?.choices?.[0]?.message?.content;
  if (typeof text !== 'string') { console.error('REWARDS_VISION_EMPTY', JSON.stringify(payload).slice(0, 300)); return Response.json({error: {code: 'vision_empty_response'}}, {status: 502}); }
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return Response.json({status: 'uncertain', confidence: 0, reason: 'Vision answer was not parseable.'});
  let parsed;
  try { parsed = JSON.parse(match[0]); } catch { return Response.json({status: 'uncertain', confidence: 0, reason: 'Vision JSON was invalid.'}); }
  return Response.json({
    status: ['approve', 'reject', 'uncertain'].includes(parsed.verdict) ? parsed.verdict : 'uncertain',
    confidence: Math.max(0, Math.min(1, Number(parsed.confidence) || 0)),
    reason: String(parsed.reason || '').slice(0, 500)
  });
}
