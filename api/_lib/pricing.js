// Reglas de precio. Todo monto en CLP entero. Se ejecuta SOLO en el servidor.
export const FREE_SHIPPING_OVER = 49990; // envío gratis si el monto de productos, después de descuentos, es MAYOR a esto
export const MAX_QTY_PER_LINE = 10;

export const REGIONS = [
  'Arica y Parinacota', 'Tarapacá', 'Antofagasta', 'Atacama', 'Coquimbo', 'Valparaíso', 'Metropolitana',
  "O'Higgins", 'Maule', 'Ñuble', 'Biobío', 'La Araucanía', 'Los Ríos', 'Los Lagos', 'Aysén', 'Magallanes',
];

export function couponDiscount(coupon, subtotal, now = new Date()) {
  if (!coupon) return { discount: 0 };
  if (!coupon.active) return { discount: 0, error: 'Ese cupón no está activo.' };
  if (coupon.expires_at && new Date(coupon.expires_at) <= now) return { discount: 0, error: 'Ese cupón está vencido.' };
  if (coupon.max_uses != null && coupon.uses >= coupon.max_uses) return { discount: 0, error: 'Ese cupón ya se agotó.' };
  if (subtotal < coupon.min_subtotal) return { discount: 0, error: 'Ese cupón requiere una compra mínima de ' + clp(coupon.min_subtotal) + '.' };
  const raw = coupon.kind === 'pct' ? Math.round(subtotal * Math.min(coupon.value, 100) / 100) : coupon.value;
  return { discount: Math.min(raw, subtotal) };
}

export function computeTotals({ lines, coupon, zone, now }) {
  const subtotal = lines.reduce((a, l) => a + l.qty * l.unit_price, 0);
  const c = couponDiscount(coupon, subtotal, now);
  const productsTotal = subtotal - c.discount; // monto de productos después de descuentos
  const free = productsTotal > FREE_SHIPPING_OVER;
  let shipping = null, shippingNote;
  if (!zone) shippingNote = 'Elige la región de despacho para calcular el envío.';
  else if (!zone.enabled) shippingNote = 'Todavía no despachamos a esa región. Escríbenos por WhatsApp.';
  else { const units = lines.reduce((a, l) => a + l.qty, 0); shipping = free ? 0 : units > 1 && zone.fee_multi ? zone.fee_multi : zone.fee; }
  return {
    subtotal, discount: c.discount, couponError: c.error, productsTotal, freeShipping: free,
    missingForFree: free ? 0 : FREE_SHIPPING_OVER + 1 - productsTotal,
    shipping, shippingNote, eta: zone?.enabled ? zone.eta : '', carrier: zone?.enabled ? zone.carrier || '' : '',
    total: shipping == null ? null : productsTotal + shipping,
  };
}

export const clp = n => '$' + Math.round(n).toLocaleString('es-CL').replace(/,/g, '.');
