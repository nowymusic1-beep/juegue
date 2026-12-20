'use strict';

const { SIZES, FINISHES, MAX_QTY, FREE_SHIPPING_ABOVE } = require('./config');

class ValidationError extends Error {
  constructor(message, code = 'INVALID') {
    super(message);
    this.code = code;
  }
}

// Valida y normaliza las líneas que llegan del cliente. El cliente nunca envía precios.
function normalizeLines(items) {
  if (!Array.isArray(items) || items.length === 0) throw new ValidationError('El carrito está vacío.', 'EMPTY');
  if (items.length > 50) throw new ValidationError('Demasiadas líneas en el carrito.');
  return items.map((raw) => {
    const model = String(raw?.model ?? '').trim();
    const finish = String(raw?.finish ?? '');
    const size = String(raw?.size ?? '');
    const qty = Number(raw?.qty);
    if (!/^[a-z0-9-]{1,60}$/.test(model)) throw new ValidationError('Modelo no válido.');
    if (!FINISHES.includes(finish)) throw new ValidationError('Terminación no válida.');
    if (!SIZES.includes(size)) throw new ValidationError('Talla no válida.');
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) throw new ValidationError('Cantidad no válida.');
    return { model, finish, size, qty };
  });
}

// Cálculo puro: sin efectos ni lectura de estado. Recibe rates, cupón y tarifa de envío.
// shippingFee = null significa que no hay tarifa aprobada: el total queda sin cerrar.
function computeQuote({ lines, rates, coupon, shippingFee }) {
  const priced = lines.map((l) => {
    const unit = rates[l.finish];
    return { ...l, unit, lineTotal: unit * l.qty };
  });
  const subtotal = priced.reduce((a, l) => a + l.lineTotal, 0);

  let discount = 0;
  let couponCode = null;
  let couponError = null;
  if (coupon) {
    if (!coupon.active) couponError = 'Ese cupón ya no está activo.';
    else {
      couponCode = coupon.code;
      discount = Math.round((subtotal * coupon.percent) / 100);
    }
  }

  const net = subtotal - discount;
  // "Supera $49.990": 49.990 paga envío; 49.991 no.
  const freeShipping = net > FREE_SHIPPING_ABOVE;
  const shipping = freeShipping ? 0 : shippingFee;
  const total = shipping === null ? null : net + shipping;

  return {
    lines: priced,
    subtotal,
    discount,
    couponCode,
    couponError,
    net,
    freeShipping,
    freeShippingAbove: FREE_SHIPPING_ABOVE,
    shipping,
    shippingConfigured: shippingFee !== null || freeShipping,
    total,
  };
}

module.exports = { normalizeLines, computeQuote, ValidationError };
