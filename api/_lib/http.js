import crypto from 'node:crypto';

export function send(res, status, data, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(data));
}

export function html(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(body);
}

export async function body(req) {
  if (req.body !== undefined && typeof req.body !== 'string') return req.body ?? {};
  if (typeof req.body === 'string') { try { return JSON.parse(req.body || '{}'); } catch { return parseForm(req.body); } }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  if ((req.headers['content-type'] || '').includes('application/x-www-form-urlencoded')) return parseForm(raw);
  try { return JSON.parse(raw); } catch { throw httpError(400, 'Solicitud mal formada.'); }
}
const parseForm = raw => Object.fromEntries(new URLSearchParams(raw));

export function query(req) {
  if (req.query) return req.query;
  return Object.fromEntries(new URL(req.url, 'http://x').searchParams);
}

export function baseUrl(req) {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto'] || 'http';
  return proto + '://' + (req.headers['x-forwarded-host'] || req.headers.host);
}

export const clientIp = req => String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();

export function httpError(status, message) { return Object.assign(new Error(message), { status, public: message }); }

export function handler(methods, fn) {
  return async (req, res) => {
    if (!methods.includes(req.method)) return send(res, 405, { error: 'Método no permitido.' }, { Allow: methods.join(', ') });
    try { await fn(req, res); }
    catch (e) {
      if (!e.public) console.error(e);
      send(res, e.status || 500, { error: e.public || 'Error interno. Intenta de nuevo en unos minutos.', ...(e.extra || {}) });
    }
  };
}

export const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');
export function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
export const randomCode = (n, alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789') =>
  Array.from(crypto.randomBytes(n), b => alphabet[b % alphabet.length]).join('');
