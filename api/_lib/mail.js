// Confirmaciones al cliente. Se encolan en la misma transacción que marca el pedido como pagado
// (una sola vez por pedido) y se envían por Resend si RESEND_API_KEY y MAIL_FROM están configurados.
import { clp } from './pricing.js';

const site = () => (process.env.SITE_URL || '').replace(/\/$/, '');
const WA = () => process.env.WHATSAPP_NUMBER || '56948427395';

export async function queueConfirmation(t, orderId) {
  const [o] = await t.query('select * from orders where id=$1', [orderId]);
  const items = await t.query('select title,size,qty,unit_price from order_items where order_id=$1', [orderId]);
  const lines = items.map(i => `• ${i.title} · Talla ${i.size} × ${i.qty} — ${clp(i.qty * i.unit_price)}`).join('\n');
  const link = site() ? `${site()}/?pedido=${o.code}&t=${o.token}` : '';
  const body = `Hola ${o.customer.name.split(' ')[0]}:

¡Gracias por comprar en ¡Juege! Recibimos el pago de tu pedido ${o.code}.

${lines}

Productos: ${clp(o.subtotal)}${o.discount ? `\nDescuento: −${clp(o.discount)}` : ''}
Envío: ${o.shipping ? clp(o.shipping) : 'Gratis'}
Total pagado: ${clp(o.total)}

${o.customer.address ? `Despacho a: ${o.customer.address}, ${o.customer.comuna}, ${o.customer.region}` : `Despacho a: ${o.customer.comuna}, ${o.customer.region}. Nos falta tu dirección (calle y número)${link ? `: complétala aquí ${link}` : '. Respóndenos con ella o escríbenos por WhatsApp.'}`}
${link ? `\nSigue tu pedido aquí: ${link}\n` : ''}
¿Dudas? Escríbenos por WhatsApp: https://wa.me/${WA()}

¡Juege!`;
  await t.query(`insert into outbox(order_id,kind,channel,to_addr,subject,body) values($1,'confirmacion','email',$2,$3,$4)
    on conflict (order_id,kind,channel) do nothing`, [orderId, o.customer.email, `¡Juege! · Pedido ${o.code} confirmado`, body]);
  if (process.env.STORE_EMAIL) await t.query(`insert into outbox(order_id,kind,channel,to_addr,subject,body) values($1,'aviso_tienda','email',$2,$3,$4)
    on conflict (order_id,kind,channel) do nothing`, [orderId, process.env.STORE_EMAIL, `Nuevo pedido pagado ${o.code} · ${clp(o.total)}`, body]);
}

export const mailConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.MAIL_FROM);

export async function flushOutbox(d) {
  if (!mailConfigured()) return;
  const rows = await d.query("select * from outbox where status in ('pendiente','error') and channel='email' order by id limit 10");
  for (const m of rows) {
    // Se marca 'enviando' primero para que dos procesos no manden el mismo correo.
    const claim = await d.query("update outbox set status='enviando' where id=$1 and status in ('pendiente','error') returning id", [m.id]);
    if (!claim.length) continue;
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': 'outbox-' + m.id },
        body: JSON.stringify({ from: process.env.MAIL_FROM, to: [m.to_addr], subject: m.subject, text: m.body }),
      });
      if (!r.ok) throw new Error('Resend ' + r.status + ' ' + (await r.text()).slice(0, 200));
      await d.query("update outbox set status='enviado', sent_at=now(), error=null where id=$1", [m.id]);
    } catch (e) {
      await d.query("update outbox set status='error', error=$2 where id=$1", [m.id, String(e.message).slice(0, 300)]);
    }
  }
}
