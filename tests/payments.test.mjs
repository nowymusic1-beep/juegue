// Reglas puras y adaptador de Mercado Pago (sin red: se simula la API).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { computeTotals, couponDiscount } from '../api/_lib/pricing.js';

test('umbral de envío gratis es estricto y se mide después del descuento', () => {
  const zone = { enabled: true, fee: 3990 };
  const t = price => computeTotals({ lines: [{ qty: 1, unit_price: price }], zone });
  assert.equal(t(49990).shipping, 3990);
  assert.equal(t(49991).shipping, 0);
  const pct = computeTotals({ lines: [{ qty: 1, unit_price: 55545 }], coupon: { kind: 'pct', value: 10, active: true, min_subtotal: 0, uses: 0 }, zone });
  assert.equal(pct.productsTotal, 49990); assert.equal(pct.shipping, 3990, '10% de $55.545 deja $49.990 → paga envío');
});

test('cupones: vencido, agotado y mínimo de compra', () => {
  const base = { kind: 'pct', value: 10, active: true, min_subtotal: 0, uses: 0 };
  assert.match(couponDiscount({ ...base, expires_at: '2000-01-01' }, 50000).error, /vencido/);
  assert.match(couponDiscount({ ...base, max_uses: 1, uses: 1 }, 50000).error, /agotó/);
  assert.match(couponDiscount({ ...base, min_subtotal: 60000 }, 50000).error, /mínima/);
  assert.equal(couponDiscount({ kind: 'amount', value: 99999, active: true, min_subtotal: 0, uses: 0 }, 20000).discount, 20000, 'nunca deja el total negativo');
});

test('Mercado Pago: valida x-signature y consulta el pago en la API', async () => {
  process.env.MP_ACCESS_TOKEN = 'TEST-token'; process.env.MP_WEBHOOK_SECRET = 'secreto-webhook';
  const mp = await import('../api/_lib/payments/mercadopago.js');
  const ts = '1735000000', reqId = 'req-1', id = '123456';
  const v1 = crypto.createHmac('sha256', 'secreto-webhook').update(`id:${id};request-id:${reqId};ts:${ts};`).digest('hex');
  const req = h => ({ headers: { 'x-request-id': reqId, 'x-signature': h } });
  const note = mp.parseWebhook(req(`ts=${ts},v1=${v1}`), { action: 'payment.updated', data: { id } }, { type: 'payment', 'data.id': id });
  assert.equal(note.paymentId, id);
  assert.throws(() => mp.parseWebhook(req(`ts=${ts},v1=${'0'.repeat(64)}`), {}, { type: 'payment', 'data.id': id }), /Firma/);
  assert.equal(mp.parseWebhook(req(''), {}, { type: 'merchant_order', 'data.id': '9' }), null, 'otros avisos se ignoran');
  const calls = [];
  globalThis.fetch = async (url, init) => { calls.push([url, init]); return new Response(JSON.stringify(url.includes('/v1/payments/') ? { id: 123456, status: 'approved', transaction_amount: 53980, currency_id: 'CLP', external_reference: 'orden-1' } : { id: 'pref-1', init_point: 'https://mp.example/checkout' }), { status: 200 }); };
  const p = await mp.getPayment(null, id);
  assert.deepEqual(p, { id: '123456', status: 'approved', amount: 53980, currency: 'CLP', orderId: 'orden-1' });
  const c = await mp.createCheckout({ id: 'orden-1', code: 'J-ABC', token: 't', total: 53980, customer: { email: 'a@b.cl', name: 'A' }, expires_at: new Date() }, 'https://tienda.cl');
  assert.equal(c.url, 'https://mp.example/checkout');
  const body = JSON.parse(calls[1][1].body);
  assert.equal(body.items[0].unit_price, 53980); assert.equal(body.items[0].currency_id, 'CLP'); assert.equal(body.external_reference, 'orden-1');
  assert.equal(body.notification_url, 'https://tienda.cl/api/webhook?provider=mercadopago');
});

test('el simulador de pagos y los cobros reales quedan bloqueados en producción', async () => {
  const { activeProvider, paymentsReason } = await import('../api/_lib/payments/index.js');
  const save = { ...process.env };
  Object.assign(process.env, { VERCEL_ENV: 'production', PAYMENT_PROVIDER: 'test', TEST_PAYMENT_SECRET: 'x'.repeat(20) });
  assert.equal(activeProvider(), null);
  Object.assign(process.env, { PAYMENT_PROVIDER: 'mercadopago', MP_ACCESS_TOKEN: 'APP_USR-x', MP_WEBHOOK_SECRET: 'y' });
  delete process.env.STORE_LIVE;
  assert.equal(activeProvider(), null); assert.match(paymentsReason(), /aprobar el lanzamiento/);
  process.env.STORE_LIVE = 'true';
  assert.equal(activeProvider()?.name, 'mercadopago');
  for (const k of Object.keys(process.env)) if (!(k in save)) delete process.env[k];
  Object.assign(process.env, save);
});
