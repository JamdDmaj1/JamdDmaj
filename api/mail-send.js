import nodemailer from 'nodemailer';

export const config = {runtime: 'nodejs', maxDuration: 30};

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({error: {code: 'method_not_allowed'}});
  const secret = String(process.env.REWARDS_PROXY_SECRET || '').trim();
  if (!secret || req.headers['x-rewards-internal-secret'] !== secret) {
    return res.status(403).json({error: {code: 'forbidden'}});
  }
  let body;
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return res.status(400).json({error: {code: 'invalid_body'}});
  }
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
    return res.status(400).json({error: {code: 'invalid_mail'}});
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
    return res.status(200).json({ok: true, messageId: info.messageId || null});
  } catch (error) {
    return res.status(502).json({error: {code: 'mail_send_failed', message: String(error?.message || error).slice(0, 240)}});
  } finally {
    transport?.close();
  }
}
