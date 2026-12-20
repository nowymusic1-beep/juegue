'use strict';

const { store } = require('../server/lib/store');
const { send, readBody, allow } = require('../server/lib/http');
const { buildQuote, ValidationError } = require('../server/lib/quote');
const { validateCustomer } = require('../server/lib/checks');
const { provider } = require('../server/lib/payments');
const { persistentStoreReady } = require('../server/lib/config');

function sameLines(a, b, totalA, totalB) {
  const norm = (list) => list.map((l) => `${l.model}|${l.finish}|${l.size}|${l.qty}`).sort().join(';');
  return norm(a) === norm(b) && totalA === totalB;
}

// Respuesta para una clave ya usada. Un pedido cancelado obliga a generar una clave nueva.
function sendExisting(res, o) {
  if (o.status === 'cancelled' || o.status === 'rejected') {
    return send(res, 409, { error: 'ORDER_NOT_PAYABLE', message: 'Este intento ya no se puede pagar. Inicia una compra nueva.', orderId: o.id });
  }
  return send(res, 200, { orderId: o.id, token: o.token, status: o.status, total: o.total, duplicate: true, paymentUrl: o.paymentUrl ?? null });
}

module.exports = async (req, res) => {
  if (!allow(req, res, ['POST'])) return;
  if (!persistentStoreReady()) {
    return send(res, 503, { error: 'STORE_NOT_PERSISTENT', message: 'La tienda aún no está lista para vender. No se realizó ningún cobro.' });
  }
  const body = await readBody(req);
  if (!body) return send(res, 400, { error: 'BAD_JSON' });

  const idempotencyKey = String(body.idempotencyKey ?? '');
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(idempotencyKey)) {
    return send(res, 400, { error: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Falta la clave de la compra.' });
  }

  // Un reintento con la misma clave devuelve el mismo pedido sin volver a reservar stock.
  const previous = await store.findOrderByKey(idempotencyKey);
  if (previous && (previous.status === 'cancelled' || previous.status === 'rejected')) {
    return sendExisting(res, previous);
  }

  let quote;
  try {
    quote = await buildQuote(body);
  } catch (e) {
    if (e instanceof ValidationError) return send(res, 400, { error: e.code, message: e.message });
    throw e;
  }
  if (quote.couponError) return send(res, 422, { error: 'COUPON_INVALID', message: quote.couponError });
  if (quote.total === null) {
    return send(res, 422, { error: 'SHIPPING_NOT_CONFIGURED', message: 'El envío todavía no tiene tarifa aprobada. No podemos cerrar este pedido.' });
  }

  // Misma clave con otro contenido: no se devuelve un pedido que no corresponde.
  if (previous && !sameLines(previous.lines, quote.lines, previous.total, quote.total)) {
    return send(res, 409, { error: 'KEY_REUSED', message: 'Tu carrito cambió. Revisa el pedido y vuelve a pagar.' });
  }

  const data = validateCustomer(body.customer ?? body);
  if (!data.ok) return send(res, 422, { error: 'CUSTOMER_INVALID', errors: data.errors });

  const pay = provider();
  if (!pay) {
    return send(res, 503, { error: 'PAYMENT_NOT_CONFIGURED', message: 'Los pagos todavía no están activos. No se realizó ningún cobro.' });
  }

  const order = {
    customer: data.value.customer,
    address: data.value.address,
    lines: quote.lines.map((l) => ({ model: l.model, finish: l.finish, size: l.size, qty: l.qty, unit: l.unit, lineTotal: l.lineTotal })),
    subtotal: quote.subtotal,
    discount: quote.discount,
    couponCode: quote.couponCode,
    shipping: quote.shipping,
    total: quote.total,
  };

  const placed = await store.placeOrder({ idempotencyKey, order });
  if (placed.error === 'OUT_OF_STOCK') {
    return send(res, 409, { error: 'OUT_OF_STOCK', message: 'Hay tallas agotadas en tu carrito. Revisa tu pedido.', short: placed.short });
  }
  if (placed.duplicate) return sendExisting(res, placed.order);

  try {
    const payment = await pay.createPayment(placed.order);
    await store.attachPayment(placed.order.id, payment.id, payment.redirectUrl);
    return send(res, 201, {
      orderId: placed.order.id,
      token: placed.order.token,
      status: placed.order.status,
      total: placed.order.total,
      duplicate: false,
      paymentUrl: payment.redirectUrl,
    });
  } catch (e) {
    // Si el proveedor falla, el pedido se cancela y el stock vuelve al inventario.
    await store.transitionOrder(placed.order.id, 'cancelled', 'Fallo al crear el pago');
    throw e;
  }
};
