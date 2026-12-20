// Mercado Pago Checkout Pro. Listo para usar con credenciales de PRUEBA del dueño; no se ha probado contra su cuenta.
import { hmac, safeEqual, httpError } from '../http.js';

export const name = 'mercadopago';
export const label = 'Mercado Pago';
const token = () => process.env.MP_ACCESS_TOKEN || '';
export const configured = () => Boolean(token() && process.env.MP_WEBHOOK_SECRET);
const API = 'https://api.mercadopago.com';

async function mp(path, init = {}) {
  const r = await fetch(API + path, { ...init, headers: { Authorization: 'Bearer ' + token(), 'Content-Type': 'application/json', ...(init.headers || {}) } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error('Mercado Pago ' + r.status + ': ' + (data.message || '')), { status: 502, public: 'No pudimos iniciar el pago. Intenta de nuevo.' });
  return data;
}

export async function createCheckout(order, base) {
  const pref = await mp('/checkout/preferences', {
    method: 'POST',
    headers: { 'X-Idempotency-Key': 'pref-' + order.id },
    body: JSON.stringify({
      items: [{ id: order.code, title: 'Pedido ¡Juege! ' + order.code, quantity: 1, unit_price: order.total, currency_id: 'CLP' }],
      payer: { email: order.customer.email, name: order.customer.name },
      external_reference: order.id,
      notification_url: base + '/api/webhook?provider=mercadopago',
      back_urls: Object.fromEntries(['success', 'failure', 'pending'].map(k => [k, `${base}/?pedido=${order.code}&t=${order.token}`])),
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
  if (type !== 'payment' || !dataId) return null; // otros avisos se ignoran
  const parts = Object.fromEntries(String(req.headers['x-signature'] || '').split(',').map(p => p.trim().split('=')));
  const manifest = `id:${/^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId};request-id:${req.headers['x-request-id'] || ''};ts:${parts.ts};`;
  if (!parts.ts || !parts.v1 || !safeEqual(parts.v1, hmac(process.env.MP_WEBHOOK_SECRET, manifest))) throw httpError(401, 'Firma inválida.');
  return { eventKey: 'mp:' + dataId + ':' + (body?.action || '') + ':' + parts.ts, paymentId: dataId };
}

export async function getPayment(_d, id) {
  const p = await mp('/v1/payments/' + encodeURIComponent(id));
  return { id: String(p.id), status: p.status, amount: p.transaction_amount, currency: p.currency_id, orderId: p.external_reference };
}
