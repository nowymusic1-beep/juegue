'use strict';

// Proveedores de pago. Por defecto NO hay ninguno: sin proveedor aprobado el checkout
// no cobra y responde PAYMENT_NOT_CONFIGURED. El modo "sandbox" simula un proveedor
// solo fuera de producción, para probar el flujo completo sin dinero real.
const crypto = require('crypto');
const { store } = require('./store');
const { isProduction } = require('./config');

function activeProviderName() {
  const name = process.env.PAYMENT_PROVIDER || '';
  if (name === 'sandbox' && isProduction()) return null;
  return name === 'sandbox' ? 'sandbox' : null;
}

const sandbox = {
  async createPayment(order) {
    const id = 'sbx-' + crypto.randomBytes(8).toString('hex');
    await store.savePayment(id, { orderId: order.id, status: 'pending' });
    return { id, redirectUrl: `/pago.html?p=${encodeURIComponent(id)}` };
  },
  // Estado que el proveedor reporta. El servidor nunca confía en un estado enviado por el cliente.
  async fetchPayment(id) {
    const p = await store.getPayment(id);
    if (!p) return null;
    return { id, orderId: p.orderId, status: p.status };
  },
};

function provider() {
  const name = activeProviderName();
  if (name === 'sandbox') return sandbox;
  return null;
}

// Mapea el estado del proveedor a estados del pedido.
const STATUS_MAP = { approved: 'paid', rejected: 'rejected', cancelled: 'cancelled', pending: 'pending_payment', in_process: 'pending_payment' };

module.exports = { provider, activeProviderName, STATUS_MAP };
