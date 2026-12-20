'use strict';

// Notificación de pago. Nunca se confía en el estado que llega en el cuerpo:
// se consulta al proveedor y se aplica el estado que reporta él.
const { store } = require('../../server/lib/store');
const { send, readBody, allow } = require('../../server/lib/http');
const { provider, STATUS_MAP } = require('../../server/lib/payments');

module.exports = async (req, res) => {
  if (!allow(req, res, ['POST'])) return;
  const pay = provider();
  if (!pay) return send(res, 503, { error: 'PAYMENT_NOT_CONFIGURED' });

  const body = await readBody(req);
  const paymentId = String(body?.paymentId ?? body?.data?.id ?? '');
  if (!paymentId) return send(res, 400, { error: 'BAD_NOTIFICATION' });

  const remote = await pay.fetchPayment(paymentId);
  if (!remote) return send(res, 404, { error: 'PAYMENT_NOT_FOUND' });

  const target = STATUS_MAP[remote.status];
  if (!target) return send(res, 200, { ok: true, applied: false, reason: 'UNKNOWN_STATUS' });

  // Misma notificación repetida: no hay efecto nuevo.
  const notificationId = `${paymentId}:${remote.status}`;
  const first = await store.markNotification(notificationId);
  if (!first) return send(res, 200, { ok: true, applied: false, reason: 'DUPLICATE' });

  const result = await store.transitionOrder(remote.orderId, target, `Pago ${remote.status}`);
  await store.setPaymentStatus(paymentId, remote.status);
  send(res, 200, { ok: true, applied: result.changed, reason: result.reason ?? null, orderStatus: target });
};
