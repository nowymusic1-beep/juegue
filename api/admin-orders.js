// Pedidos pagados con Mercado Pago (solo con sesión de administración).
const { config, checkAdmin, json } = require('./_lib/shop');
const STATES = { approved: 'Pagado', pending: 'Pendiente', in_process: 'Pendiente', authorized: 'Pendiente', rejected: 'Fallido', cancelled: 'Cancelado', refunded: 'Reembolsado', charged_back: 'Contracargo' };

module.exports = async (req, res) => {
  if (!checkAdmin(req)) return json(res, 401, { error: 'Sesión vencida. Ingresa la clave otra vez.' });
  if (!config().onlinePayment) return json(res, 200, { orders: [], note: 'El pago en línea aún no está activado.' });
  try {
    const r = await fetch('https://api.mercadopago.com/v1/payments/search?sort=date_created&criteria=desc&limit=50', {
      headers: { Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN}` },
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return json(res, 502, { error: 'Mercado Pago no respondió.' });
    const orders = (data.results || []).map(p => {
      const m = p.metadata || {};
      return {
        id: p.external_reference || String(p.id),
        payment: String(p.id),
        state: STATES[p.status] || p.status,
        date: p.date_created,
        total: p.transaction_amount,
        customer: m.cliente || '', phone: m.telefono || '', address: [m.direccion, m.comuna].filter(Boolean).join(', '),
        detail: m.detalle || p.description || '', shipping: m.envio || '', coupon: m.cupon || '',
      };
    });
    json(res, 200, { orders });
  } catch (e) {
    json(res, 502, { error: 'Mercado Pago no respondió.' });
  }
};
