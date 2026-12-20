'use strict';

const { store } = require('./store');
const { normalizeLines, computeQuote, ValidationError } = require('./pricing');

// Construye la cotización completa a partir de lo que envía el cliente.
// Precios, cupón y envío se leen del servidor; el cliente solo aporta líneas y código.
async function buildQuote(body) {
  const lines = normalizeLines(body?.items);
  const settings = await store.getSettings();
  let coupon = null;
  let couponError = null;
  const code = String(body?.coupon ?? '').trim();
  if (code) {
    coupon = await store.getCoupon(code);
    if (!coupon) couponError = 'Ese cupón no es válido.';
  }
  const quote = computeQuote({ lines, rates: settings.rates, coupon, shippingFee: settings.shippingFee });
  if (couponError) quote.couponError = couponError;

  // Disponibilidad por línea, para que la interfaz muestre "agotada" antes de pagar.
  const inventory = [];
  for (const l of quote.lines) {
    const available = await store.getStock(l.model, l.finish, l.size);
    inventory.push({ model: l.model, finish: l.finish, size: l.size, requested: l.qty, available, ok: available >= l.qty });
  }
  quote.stock = inventory;
  quote.inStock = inventory.every((x) => x.ok);
  return quote;
}

module.exports = { buildQuote, ValidationError };
