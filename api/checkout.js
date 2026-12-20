// Crea un cobro de Mercado Pago Checkout Pro con los precios del servidor.
const { config, buildOrder, orderId, siteUrl, json } = require('./_lib/shop');
const CLP = n => '$' + n.toLocaleString('es-CL');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido.' });
  if (!config().onlinePayment) return json(res, 503, { error: 'El pago en línea aún no está activado. Envía tu pedido por WhatsApp.' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  const order = buildOrder(body);
  if (order.error) return json(res, 400, { error: order.error });

  const id = orderId();
  const base = siteUrl(req);
  const count = order.lines.reduce((a, l) => a + l.qty, 0);
  const detail = order.lines.map(l => `${l.qty}x ${l.title} ${l.size} ${l.finish}`).join('; ');
  const items = [{
    id,
    title: `Pedido ¡Juege! ${id} · ${count} camiseta${count === 1 ? '' : 's'}`,
    description: detail.slice(0, 250),
    category_id: 'fashion',
    quantity: 1,
    currency_id: 'CLP',
    unit_price: order.net,
  }];
  if (order.shipping > 0) items.push({ id: 'envio', title: 'Envío', quantity: 1, currency_id: 'CLP', unit_price: order.shipping });

  const c = order.customer;
  const pref = {
    items,
    payer: { name: c.name, ...(c.email ? { email: c.email } : {}), phone: { number: c.phone } },
    external_reference: id,
    statement_descriptor: 'JUEGE',
    back_urls: {
      success: `${base}/?pago=ok&pedido=${id}`,
      pending: `${base}/?pago=pendiente&pedido=${id}`,
      failure: `${base}/?pago=error&pedido=${id}`,
    },
    auto_return: 'approved',
    metadata: {
      pedido: id, cliente: c.name, telefono: c.phone, correo: c.email, direccion: c.address, comuna: c.comuna,
      notas: c.notes, cupon: order.coupon, descuento: order.discount, envio: order.shippingKnown ? CLP(order.shipping) : 'por coordinar',
      detalle: detail.slice(0, 900),
    },
  };

  try {
    const r = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.MP_ACCESS_TOKEN}`, 'Content-Type': 'application/json', 'X-Idempotency-Key': id },
      body: JSON.stringify(pref),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.init_point) {
      console.error('Mercado Pago rechazó la preferencia', r.status, data && data.message);
      return json(res, 502, { error: 'No pudimos abrir Mercado Pago. Intenta de nuevo o envía tu pedido por WhatsApp.' });
    }
    json(res, 200, { orderId: id, url: data.init_point, total: order.total, shippingKnown: order.shippingKnown });
  } catch (e) {
    console.error('Error de red con Mercado Pago', e && e.message);
    json(res, 502, { error: 'No pudimos abrir Mercado Pago. Intenta de nuevo o envía tu pedido por WhatsApp.' });
  }
};
