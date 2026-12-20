// Lógica compartida de la tienda: precios, validación del pedido y sesión de administración.
// Toda la configuración sale de variables de entorno de Vercel (ver README).
const crypto = require('crypto');
const catalog = require('./catalog.json');

const SIZES = ['S', 'M', 'L', 'XL', 'XXL'];
const FREE_SHIP_ABOVE = 49990;
const int = (v, d) => { const n = Number.parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? n : d; };

function config() {
  const env = process.env;
  return {
    whatsapp: String(env.WHATSAPP_NUMBER || '56948427395').replace(/\D/g, ''),
    prices: {
      regular: { label: 'Normal', price: int(env.PRICE_REGULAR, 20000), old: int(env.PRICE_REGULAR_OLD, 25000) },
      thermal: { label: 'G5', price: int(env.PRICE_THERMAL, 25000), old: int(env.PRICE_THERMAL_OLD, 30000) },
    },
    // Costo de envío para compras que no llegan al envío gratis. Sin valor: el envío se coordina por WhatsApp.
    shippingFee: env.SHIPPING_FEE_CLP === undefined || env.SHIPPING_FEE_CLP === '' ? null : int(env.SHIPPING_FEE_CLP, null),
    freeShipAbove: FREE_SHIP_ABOVE,
    onlinePayment: Boolean(env.MP_ACCESS_TOKEN),
    adminEnabled: Boolean(env.ADMIN_PASSWORD && env.ADMIN_PASSWORD.length >= 10),
  };
}

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

// Cupón de la ruleta: JUEGUE-<5..10>-<8 hex>. La ruleta corre en el navegador, así que el
// servidor solo acepta ese formato y nunca más de 10 %.
function couponPct(code) {
  const m = /^JUEGUE-(\d{1,2})-[0-9A-F]{8}$/.exec(String(code || '').trim().toUpperCase());
  if (!m) return 0;
  const pct = Number(m[1]);
  return pct >= 5 && pct <= 10 ? pct : 0;
}

// Arma el pedido con precios del servidor. Devuelve { error } si algo no cuadra.
function buildOrder(body) {
  const cfg = config();
  const items = Array.isArray(body?.items) ? body.items : [];
  if (!items.length || items.length > 30) return { error: 'El carrito está vacío o tiene demasiadas líneas.' };
  const lines = [];
  for (const x of items) {
    const p = catalog.products.find(y => y.id === x?.id);
    const finish = cfg.prices[x?.finish] ? x.finish : null;
    const qty = Number(x?.qty);
    if (!p || !finish || !SIZES.includes(x?.size) || !Number.isInteger(qty) || qty < 1 || qty > 99)
      return { error: 'Hay un producto que ya no está disponible. Revisa el carrito.' };
    const m = p.models.find(y => y.id === x.model) || p.models[0];
    const unit = cfg.prices[finish].price;
    lines.push({ title: m ? m.title : p.club, club: p.club, size: x.size, finish: cfg.prices[finish].label, qty, unit, amount: unit * qty });
  }
  const subtotal = lines.reduce((a, l) => a + l.amount, 0);
  const pct = couponPct(body?.coupon);
  const discount = pct ? Math.round(subtotal * pct / 100) : 0;
  const net = subtotal - discount;
  const freeShipping = net > FREE_SHIP_ABOVE;
  const shipping = freeShipping ? 0 : (cfg.shippingFee ?? 0);
  const c = body?.customer || {};
  const customer = {
    name: clean(c.name, 80), phone: clean(c.phone, 30), email: clean(c.email, 120),
    address: clean(c.address, 160), comuna: clean(c.comuna, 60), notes: clean(c.notes, 200),
  };
  if (customer.name.length < 2 || customer.phone.replace(/\D/g, '').length < 8 || customer.address.length < 4 || customer.comuna.length < 2)
    return { error: 'Completa nombre, teléfono, dirección y comuna.' };
  if (customer.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) return { error: 'Revisa el correo.' };
  return {
    lines, subtotal, pct, coupon: pct ? String(body.coupon).trim().toUpperCase() : '', discount, net, freeShipping,
    shipping, shippingKnown: freeShipping || cfg.shippingFee !== null, total: net + shipping, customer,
  };
}

function orderId() {
  const d = new Date(Date.now() - 3 * 3600e3).toISOString().slice(2, 10).replace(/-/g, '');
  return 'J' + d + '-' + crypto.randomBytes(3).toString('hex').toUpperCase();
}

// Sesión de administración: token firmado con la clave, válido 12 horas.
const adminKey = () => crypto.createHash('sha256').update('juegue-admin|' + (process.env.ADMIN_PASSWORD || '')).digest();
function signAdmin() {
  const exp = Date.now() + 12 * 3600e3;
  const sig = crypto.createHmac('sha256', adminKey()).update(String(exp)).digest('base64url');
  return exp + '.' + sig;
}
function checkAdmin(req) {
  if (!config().adminEnabled) return false;
  const tok = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const [exp, sig] = tok.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const good = crypto.createHmac('sha256', adminKey()).update(String(exp)).digest('base64url');
  return good.length === sig.length && crypto.timingSafeEqual(Buffer.from(good), Buffer.from(sig));
}
function passwordOk(given) {
  const real = process.env.ADMIN_PASSWORD || '';
  if (real.length < 10) return false;
  const a = crypto.createHash('sha256').update(String(given || '')).digest();
  const b = crypto.createHash('sha256').update(real).digest();
  return crypto.timingSafeEqual(a, b);
}

function siteUrl(req) {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, '');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return 'https://' + host;
}

function json(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

module.exports = { config, buildOrder, orderId, signAdmin, checkAdmin, passwordOk, siteUrl, json, couponPct };
