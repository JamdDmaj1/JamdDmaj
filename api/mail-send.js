import nodemailer from 'nodemailer';

export const config = {runtime: 'nodejs', maxDuration: 30};

export default async function handler(request) {
  if (request.method !== 'POST') return Response.json({error: {code: 'method_not_allowed'}}, {status: 405});
  const secret = String(process.env.REWARDS_PROXY_SECRET || '').trim();
  if (!secret || request.headers.get('x-rewards-internal-secret') !== secret) {
    return Response.json({error: {code: 'forbidden'}}, {status: 403});
  }
  let body;
  try { body = await request.json(); } catch { return Response.json({error: {code: 'invalid_body'}}, {status: 400}); }
  const to = String(body.to || '').trim();
  const subject = String(body.subject || '').trim();
  const text = String(body.text || '').trim();
  const smtp = body.smtp || {};
  const host = String(smtp.host || '').trim();
  const port = Number(smtp.port || 0);
  const user = String(smtp.user || '').trim();
  const pass = String(smtp.pass || '').trim();
  const from = String(smtp.from || user).trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || !subject || !text || text.length > 10000 || !host || !(port > 0) || !user || !pass || !from) {
    return Response.json({error: {code: 'invalid_mail'}}, {status: 400});
  }
  let transport;
  try {
    transport = nodemailer.createTransport({
      host, port, secure: smtp.secure === true,
      auth: {user, pass},
      connectionTimeout: 12000,
      greetingTimeout: 12000,
      socketTimeout: 20000
    });
    const info = await transport.sendMail({from, to, subject, text});
    return Response.json({ok: true, messageId: info.messageId || null});
  } catch (error) {
    return Response.json({error: {code: 'mail_send_failed', message: String(error?.message || error).slice(0, 240)}}, {status: 502});
  } finally {
    transport?.close();
  }
}
