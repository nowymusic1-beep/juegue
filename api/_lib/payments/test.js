// Pasarela SIMULADA para pruebas. Imita a un proveedor real: página de pago externa, notificación
// firmada al servidor y consulta del pago por id (el servidor nunca confía en el contenido de la notificación).
import { hmac, safeEqual, httpError } from '../http.js';

export const name = 'test';
export const label = 'Pago de prueba (simulado)';
const secret = () => process.env.TEST_PAYMENT_SECRET || '';
export const configured = () => secret().length >= 16;

export const sign = data => hmac(secret(), 'test-pay.' + data);

export async function createCheckout(order, base) {
  return { url: `${base}/api/test-pay?o=${encodeURIComponent(order.id)}&s=${sign(order.id)}`, ref: null };
}

export function parseWebhook(req, body) {
  const id = String(body?.id ?? '');
  if (!id || !safeEqual(req.headers['x-test-signature'] || '', sign(id))) throw httpError(401, 'Firma inválida.');
  return { eventKey: String(body.event_id || id + ':' + (body.attempt ?? 0)), paymentId: id };
}

export async function getPayment(d, id) {
  const [p] = await d.query('select * from test_payments where id=$1', [id]);
  if (!p) return null;
  return { id: p.id, status: p.status, amount: p.amount, currency: p.currency, orderId: p.order_id };
}
