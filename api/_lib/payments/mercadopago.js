// Mercado Pago Checkout Pro. Por defecto usa la API de Orders (POST /v1/orders); MP_CHECKOUT=preferences usa la
// API anterior de preferencias. Orders no acepta credenciales de prueba: el sandbox usa usuarios de prueba con
// credenciales de producción, y el correo del comprador debe terminar en @testuser.com.
import { hmac, safeEqual, httpError } from '../http.js';

export const name = 'mercadopago';
export const label = 'Mercado Pago';
const token = () => process.env.MP_ACCESS_TOKEN || '';
export const configured = () => Boolean(token() && process.env.MP_WEBHOOK_SECRET);
const useOrders = () => process.env.MP_CHECKOUT !== 'preferences';
const API = 'https://api.mercadopago.com';

async function mp(path, init = {}) {
  const r = await fetch(API + path, { ...init, headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json', ...(init.headers || {}) } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const code = data.errors?.[0]?.code || data.message || '';
    const msg = code === 'invalid_email_for_sandbox' ? 'En pruebas usa el correo del comprador de prueba de Mercado Pago (termina en @testuser.com).' : 'No pudimos iniciar el pago. Intenta de nuevo.';
    throw Object.assign(new Error('Mercado Pago ' + r.status + ': ' + code), { status: 502, public: msg });
  }
  return data;
}

const backUrl = (order, base) => `${base}/?pedido=${order.code}&t=${order.token}`;
const minutesLeft = order => Math.max(5, Math.ceil((new Date(order.expires_at) - Date.now()) / 60e3));
function payerEmail(email) {
  // En sandbox Mercado Pago exige el correo del comprador de prueba.
  const test = process.env.MP_TEST_PAYER_EMAIL;
  return test && process.env.VERCEL_ENV !== 'production' && !email.endsWith('@testuser.com') ? test : email;
}

export async function createCheckout(order, base) {
  const [first, ...rest] = order.customer.name.split(' ');
  if (useOrders()) {
    const o = await mp('/v1/orders', {
      method: 'POST',
      headers: { 'X-Idempotency-Key': 'juege-order-' + order.id },
      body: JSON.stringify({
        type: 'online', processing_mode: 'manual', capture_mode: 'automatic_async',
        total_amount: String(order.total),
        external_reference: order.id,
        expiration_time: `PT${minutesLeft(order)}M`,
        description: 'Pedido ¡Juege! ' + order.code,
        payer: { email: payerEmail(order.customer.email), first_name: first, last_name: rest.join(' ') || undefined },
        config: {
          statement_descriptor: 'JUEGE',
          online: { success_url: backUrl(order, base), failure_url: backUrl(order, base), pending_url: backUrl(order, base), auto_return: 'approved' },
        },
        items: [{ external_code: order.code, title: 'Pedido ¡Juege! ' + order.code, quantity: 1, unit_price: String(order.total) }],
      }),
    });
    return { url: o.checkout_url, ref: o.id };
  }
  const pref = await mp('/checkout/preferences', {
    method: 'POST',
    headers: { 'X-Idempotency-Key': 'pref-' + order.id },
    body: JSON.stringify({
      items: [{ id: order.code, title: 'Pedido ¡Juege! ' + order.code, quantity: 1, unit_price: order.total, currency_id: 'CLP' }],
      payer: { email: payerEmail(order.customer.email), name: order.customer.name },
      external_reference: order.id,
      notification_url: base + '/api/webhook?provider=mercadopago',
      back_urls: Object.fromEntries(['success', 'failure', 'pending'].map(k => [k, backUrl(order, base)])),
      auto_return: 'approved',
      statement_descriptor: 'JUEGE',
      expires: true,
      expiration_date_to: new Date(order.expires_at).toISOString(),
    }),
  });
  return { url: pref.init_point, ref: pref.id };
}

// Valida x-signature (HMAC-SHA256 de "id:<data.id>;request-id:<x-request-id>;ts:<ts>;").
export function parseWebhook(req, body, q) {
  const dataId = String(q['data.id'] ?? body?.data?.id ?? '');
  const type = q.type ?? q.topic ?? body?.type;
  if (!['payment', 'order'].includes(type) || !dataId) return null; // otros avisos se ignoran
  const parts = Object.fromEntries(String(req.headers['x-signature'] || '').split(',').map(p => p.trim().split('=')));
  const manifest = `id:${/^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId};request-id:${req.headers['x-request-id'] || ''};ts:${parts.ts};`;
  if (!parts.ts || !parts.v1 || !safeEqual(parts.v1, hmac(process.env.MP_WEBHOOK_SECRET, manifest))) throw httpError(401, 'Firma inválida.');
  return { eventKey: 'mp:' + type + ':' + dataId + ':' + (body?.action || '') + ':' + parts.ts, paymentId: (type === 'order' ? 'order:' : '') + dataId };
}

// Estado de la order (API de Orders) → estado interno.
const ORDER_STATUS = { processed: 'approved', failed: 'rejected', canceled: 'cancelled', expired: 'cancelled', processing: 'pending', action_required: 'pending', refunded: 'refunded', charged_back: 'charged_back' };

export async function getPayment(d, id) {
  if (String(id).startsWith('order:')) {
    const o = await mp('/v1/orders/' + encodeURIComponent(id.slice(6)));
    const status = o.status === 'processed' && o.status_detail !== 'accredited' ? 'pending' : ORDER_STATUS[o.status] ?? o.status;
    return { id: String(o.id), status, amount: Number(o.total_paid_amount ?? 0) || (status === 'approved' ? Number(o.total_amount) : 0), currency: o.currency || 'CLP', orderId: o.external_reference };
  }
  const p = await mp('/v1/payments/' + encodeURIComponent(id));
  // Con la API de Orders manda la order: el aviso de su pago interno trae otro id y parecería un segundo pago.
  const [own] = d ? await d.query('select provider_ref from orders where id=$1', [p.external_reference ?? '']) : [];
  if (/^ORD/.test(own?.provider_ref || '')) return getPayment(d, 'order:' + own.provider_ref);
  return { id: String(p.id), status: p.status, amount: p.transaction_amount, currency: p.currency_id, orderId: p.external_reference };
}
