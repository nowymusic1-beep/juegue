'use strict';

// Simulador de proveedor. Solo existe con PAYMENT_PROVIDER=sandbox y fuera de producción.
const { store } = require('../../server/lib/store');
const { send, readBody, allow } = require('../../server/lib/http');
const { activeProviderName } = require('../../server/lib/payments');

const RESULTS = new Set(['approved', 'rejected', 'pending']);

module.exports = async (req, res) => {
  if (activeProviderName() !== 'sandbox') return send(res, 404, { error: 'NOT_FOUND' });
  if (!allow(req, res, ['GET', 'POST'])) return;

  if (req.method === 'GET') {
    const id = String(req.query?.p ?? '');
    const p = id ? await store.getPayment(id) : null;
    if (!p) return send(res, 404, { error: 'NOT_FOUND' });
    const order = await store.getOrder(p.orderId);
    return send(res, 200, { paymentId: id, orderId: p.orderId, status: p.status, total: order?.total ?? null });
  }

  const body = await readBody(req);
  const id = String(body?.paymentId ?? '');
  if (!RESULTS.has(body?.result) || !(await store.getPayment(id))) {
    return send(res, 400, { error: 'BAD_REQUEST' });
  }
  await store.setPaymentStatus(id, body.result);
  send(res, 200, { ok: true, paymentId: id, status: body.result });
};
