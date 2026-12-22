// Sesión de administración: clave ADMIN_PASSWORD + cookie firmada con ADMIN_SESSION_SECRET.
import { hmac, safeEqual, httpError, clientIp } from './http.js';

const COOKIE = 'jg_admin';
const HOURS = 8;

function secret() {
  const s = process.env.ADMIN_SESSION_SECRET;
  if (!s || s.length < 32 || !process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 12)
    throw httpError(503, 'El panel no está configurado (faltan ADMIN_PASSWORD de 12+ caracteres y ADMIN_SESSION_SECRET de 32+).');
  return s;
}

export async function login(d, req, password) {
  const s = secret(), ip = clientIp(req);
  const [{ n }] = await d.query("select count(*)::int as n from login_attempts where ip=$1 and at > now() - interval '15 minutes'", [ip]);
  if (n >= 5) throw httpError(429, 'Demasiados intentos. Espera 15 minutos.');
  if (!safeEqual(hmac(s, String(password ?? '')), hmac(s, process.env.ADMIN_PASSWORD))) {
    await d.query('insert into login_attempts(ip) values($1)', [ip]);
    throw httpError(401, 'Clave incorrecta.');
  }
  await d.query('delete from login_attempts where ip=$1', [ip]);
  const exp = Date.now() + HOURS * 3600e3;
  const value = exp + '.' + hmac(s, 'admin.' + exp);
  return cookie(value, HOURS * 3600);
}

export function logoutCookie() { return cookie('', 0); }

function cookie(value, maxAge) {
  const secure = process.env.NODE_ENV === 'test' || process.env.INSECURE_COOKIES === '1' ? '' : '; Secure';
  return `${COOKIE}=${value}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

export function requireAdmin(req) {
  const s = secret();
  const raw = String(req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1) || '';
  const [exp, sig] = raw.split('.');
  if (!exp || !sig || Number(exp) < Date.now() || !safeEqual(sig, hmac(s, 'admin.' + exp))) throw httpError(401, 'Inicia sesión en el panel.');
  // Protección CSRF adicional para métodos que escriben.
  if (req.method !== 'GET' && req.headers['x-juege-admin'] !== '1') throw httpError(403, 'Solicitud no permitida.');
}
