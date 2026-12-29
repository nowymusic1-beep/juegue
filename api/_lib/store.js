// Lógica de la tienda. Toda cifra que llega del navegador se ignora: precios, descuentos y envío se recalculan aquí.
import crypto from 'node:crypto';
import { computeTotals, REGIONS, MAX_QTY_PER_LINE, clp } from './pricing.js';
import { httpError, randomCode } from './http.js';
import { activeProvider, provider as providerByName, paymentsReason } from './payments/index.js';
import { queueConfirmation, flushOutbox } from './mail.js';
import { COMMUNES } from './communes.js';

export const ADULT_SIZES = ['S', 'M', 'L', 'XL', 'XXL'];
export const KID_SIZES = ['8', '10', '12', '14', '16'];
export const SIZES = [...ADULT_SIZES, ...KID_SIZES];
const HOLD_MINUTES = 45;      // reserva de stock mientras el cliente paga
const PENDING_HOLD_HOURS = 72; // si el proveedor informa pago pendiente

const log = (t, orderId, msg) => t.query('insert into order_log(order_id,msg) values($1,$2)', [orderId, msg]);

// ---------- Catálogo público ----------
export async function publicCatalog(d) {
  await releaseExpired(d);
  const rows = await d.query(`
    select m.id, m.team_id, m.title, m.image, m.version, m.price, m.assets, t.club, t.grp, v.size, v.stock
    from models m join teams t on t.id=m.team_id join variants v on v.model_id=m.id
    where m.active and m.price is not null order by t.sort, m.sort`);
  const models = new Map();
  for (const r of rows) {
    const m = models.get(r.id) ?? { id: r.id, team: r.team_id, club: r.club, group: r.grp, title: r.title, image: r.image, assets: r.assets, version: r.version, price: r.price, sizes: {} };
    m.sizes[r.size] = Math.min(r.stock, MAX_QTY_PER_LINE); // no se publica el stock exacto sobre 10
    models.set(r.id, m);
  }
  // Solo se publican modelos con al menos una talla disponible.
  return [...models.values()].filter(m => Object.values(m.sizes).some(n => n > 0));
}

export async function zones(d) {
  const rows = await d.query('select region, fee, fee_multi, carrier, enabled, eta from shipping_zones');
  const by = Object.fromEntries(rows.map(r => [r.region, r]));
  return REGIONS.map(region => by[region] ?? { region, fee: 0, fee_multi: 0, carrier: '', enabled: false, eta: '' });
}

// ---------- Cotización ----------
function cleanItems(items) {
  if (!Array.isArray(items) || !items.length) throw httpError(400, 'Tu carrito está vacío.');
  if (items.length > 30) throw httpError(400, 'Demasiados productos en un pedido.');
  const merged = new Map();
  for (const it of items) {
    const model = String(it?.model ?? ''), size = String(it?.size ?? ''), qty = Number(it?.qty);
    if (!model || !SIZES.includes(size) || !Number.isInteger(qty) || qty < 1) throw httpError(400, 'Hay un producto inválido en el carrito.');
    const k = model + '|' + size;
    merged.set(k, { model, size, qty: Math.min(MAX_QTY_PER_LINE, (merged.get(k)?.qty ?? 0) + qty) });
  }
  return [...merged.values()];
}

async function priceLines(t, items, lock = false) {
  const lines = [], problems = [];
  for (const it of items) {
    const [row] = await t.query(`select m.id, m.title, m.price, m.active, t.club, v.stock from models m join teams t on t.id=m.team_id
      join variants v on v.model_id=m.id and v.size=$2 where m.id=$1${lock ? ' for update of v' : ''}`, [it.model, it.size]);
    if (!row || !row.active || row.price == null) { problems.push({ ...it, reason: 'no_disponible', available: 0 }); continue; }
    if (row.stock < it.qty) { problems.push({ ...it, reason: row.stock ? 'stock_insuficiente' : 'agotado', available: row.stock }); continue; }
    lines.push({ model_id: row.id, size: it.size, qty: it.qty, unit_price: row.price, title: row.title, club: row.club });
  }
  return { lines, problems };
}

async function findCoupon(t, code) {
  const c = String(code ?? '').trim().toUpperCase();
  if (!c) return { coupon: null };
  const [coupon] = await t.query('select * from coupons where code=$1', [c]);
  return coupon ? { coupon } : { coupon: null, error: 'Ese cupón no existe.' };
}

async function zoneFor(t, region) {
  if (!region) return null;
  if (!REGIONS.includes(region)) throw httpError(400, 'Región inválida.');
  const [z] = await t.query('select * from shipping_zones where region=$1', [region]);
  return z ?? { region, enabled: false, fee: 0, eta: '' };
}

export async function quote(d, input) {
  await releaseExpired(d);
  const items = cleanItems(input.items);
  const { lines, problems } = await priceLines(d, items);
  const { coupon, error } = await findCoupon(d, input.coupon);
  const totals = computeTotals({ lines, coupon, zone: await zoneFor(d, input.region) });
  return { lines, problems, coupon: coupon && !totals.couponError ? coupon.code : null, couponError: error || totals.couponError, ...totals, payments: paymentsReason() === '' ? activeProvider().label : null };
}

// ---------- Checkout ----------
function cleanCustomer(c = {}) {
  const s = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
  const out = { name: s(c.name, 80), email: s(c.email, 120).toLowerCase(), phone: s(c.phone, 20).replace(/[^\d+]/g, ''), rut: s(c.rut, 12),
    region: s(c.region, 40), comuna: s(c.comuna, 60), address: s(c.address, 160), notes: s(c.notes, 300) };
  if (/^9\d{8}$/.test(out.phone)) out.phone = '+56' + out.phone;
  if (/^569\d{8}$/.test(out.phone)) out.phone = '+' + out.phone;
  const bad = [];
  if (out.name.length < 3) bad.push('name');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(out.email)) bad.push('email');
  if (!/^\+?\d{8,12}$/.test(out.phone)) bad.push('phone');
  if (!REGIONS.includes(out.region)) bad.push('region');
  // La comuna y la dirección se pueden dar después de pagar (el envío se cobra por región).
  // Si vienen, se validan igual que antes.
  if (out.comuna || out.address) {
    if (!COMMUNES[out.region]?.includes(out.comuna)) bad.push('comuna');
    if (out.address.length < 5) bad.push('address');
  }
  if (bad.length) throw Object.assign(httpError(400, 'Revisa tus datos.'), { extra: { fields: bad } });
  return out;
}

export const hasAddress = c => Boolean(c?.comuna && c?.address);

// ---------- Dirección después de pagar ----------
const ADDRESS_OPEN = ['pending_payment', 'paid'];
// Una sola regla para la API y el formulario: se puede dar o cambiar la dirección mientras el pedido no haya salido.
const addressOpen = o => ADDRESS_OPEN.includes(o.status) && !['despachado', 'entregado'].includes(o.fulfillment);
export async function saveAddress(d, code, token, input = {}) {
  const s = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
  return d.tx(async t => {
    const [o] = await t.query('select * from orders where code=$1 for update', [String(code ?? '')]);
    if (!o || !token || o.token !== String(token)) throw httpError(404, 'No encontramos ese pedido.');
    if (!ADDRESS_OPEN.includes(o.status)) throw httpError(409, 'Este pedido ya no está activo.');
    if (['despachado', 'entregado'].includes(o.fulfillment)) throw httpError(409, 'Tu pedido ya salió. Escríbenos por WhatsApp para cambiar la dirección.');
    const a = { comuna: s(input.comuna, 60), address: s(input.address, 160), notes: s(input.notes, 300) };
    const bad = [];
    if (!COMMUNES[o.region]?.includes(a.comuna)) bad.push('comuna');
    if (a.address.length < 5) bad.push('address');
    if (bad.length) throw Object.assign(httpError(400, 'Revisa la dirección.'), { extra: { fields: bad } });
    const had = hasAddress(o.customer);
    const customer = { ...o.customer, ...a };
    await t.query('update orders set customer=$2::text::jsonb where id=$1', [o.id, JSON.stringify(customer)]);
    await log(t, o.id, (had ? 'El cliente cambió la dirección: ' : 'El cliente completó la dirección: ') + `${a.address}, ${a.comuna}.`);
    return { ok: true };
  });
}

export async function checkout(d, input, { base, ip }) {
  const prov = activeProvider();
  if (!prov) throw httpError(503, 'El pago en línea aún no está habilitado. Escríbenos por WhatsApp para comprar.');
  const idem = String(input.idempotencyKey ?? '');
  if (!/^[a-zA-Z0-9-]{16,64}$/.test(idem)) throw httpError(400, 'Solicitud inválida.');
  await releaseExpired(d);

  const [existing] = await d.query('select * from orders where idem_key=$1', [idem]);
  if (existing) return resumeCheckout(d, existing, prov, base);

  const customer = cleanCustomer(input.customer);
  const items = cleanItems(input.items);
  const [{ n }] = await d.query("select count(*)::int as n from orders where status='pending_payment' and (ip=$1 or customer->>'email'=$2)", [ip, customer.email]);
  if (n >= 3) throw httpError(429, 'Tienes pedidos sin pagar. Termina uno de ellos o espera 45 minutos.');

  const order = await d.tx(async t => {
    const { lines, problems } = await priceLines(t, items, true);
    if (problems.length) throw Object.assign(httpError(409, 'Algunas tallas ya no están disponibles.'), { extra: { problems } });
    const { coupon, error } = await findCoupon(t, input.coupon);
    if (error) throw httpError(409, error);
    const zone = await zoneFor(t, customer.region);
    const totals = computeTotals({ lines, coupon, zone });
    if (totals.couponError) throw httpError(409, totals.couponError);
    if (totals.total == null) throw httpError(409, totals.shippingNote);
    if (input.expectedTotal != null && Number(input.expectedTotal) !== totals.total)
      throw Object.assign(httpError(409, 'El total cambió. Revisa el resumen antes de pagar.'), { extra: { total: totals.total } });

    for (const l of lines) {
      const r = await t.query('update variants set stock=stock-$3 where model_id=$1 and size=$2 and stock>=$3 returning stock', [l.model_id, l.size, l.qty]);
      if (!r.length) throw Object.assign(httpError(409, 'Algunas tallas ya no están disponibles.'), { extra: { problems: [{ model: l.model_id, size: l.size, reason: 'agotado' }] } });
    }
    if (coupon) {
      const r = await t.query('update coupons set uses=uses+1 where code=$1 and (max_uses is null or uses<max_uses) returning uses', [coupon.code]);
      if (!r.length) throw httpError(409, 'Ese cupón ya se agotó.');
    }
    const o = {
      id: crypto.randomUUID(), status: 'pending_payment', code: 'J-' + randomCode(6), token: crypto.randomBytes(18).toString('base64url'),
      customer, region: customer.region, ...totals, coupon_code: coupon?.code ?? null,
      expires_at: new Date(Date.now() + HOLD_MINUTES * 60e3),
    };
    await t.query(`insert into orders(id,code,token,status,customer,region,subtotal,discount,shipping,total,coupon_code,provider,idem_key,ip,expires_at)
      values($1,$2,$3,'pending_payment',$4::text::jsonb,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [o.id, o.code, o.token, JSON.stringify(customer), o.region, o.subtotal, o.discount, o.shipping, o.total, o.coupon_code, prov.name, idem, ip, o.expires_at]);
    for (const l of lines) await t.query('insert into order_items(order_id,model_id,size,qty,unit_price,title) values($1,$2,$3,$4,$5,$6)', [o.id, l.model_id, l.size, l.qty, l.unit_price, l.title]);
    await log(t, o.id, `Pedido creado. Total ${clp(o.total)} (productos ${clp(o.subtotal)}, descuento ${clp(o.discount)}, envío ${clp(o.shipping)}). Stock reservado.` + (hasAddress(customer) ? '' : ' Dirección: la completa el cliente después de pagar.'));
    return o;
  });
  return resumeCheckout(d, order, prov, base);
}

async function resumeCheckout(d, order, prov, base) {
  if (order.status !== 'pending_payment') return { code: order.code, token: order.token, status: order.status, redirect: null };
  try {
    const { url, ref } = await prov.createCheckout(order, base);
    if (ref) await d.query('update orders set provider_ref=$2 where id=$1', [order.id, ref]);
    return { code: order.code, token: order.token, status: 'pending_payment', total: order.total, redirect: url };
  } catch (e) {
    await d.tx(t => cancelOrder(t, order.id, 'No se pudo iniciar el pago: ' + e.message));
    throw e;
  }
}

// ---------- Stock ----------
async function releaseStock(t, orderId) {
  const [o] = await t.query('update orders set stock_held=false where id=$1 and stock_held returning coupon_code', [orderId]);
  if (!o) return false;
  for (const it of await t.query('select model_id,size,qty from order_items where order_id=$1', [orderId]))
    await t.query('update variants set stock=stock+$3 where model_id=$1 and size=$2', [it.model_id, it.size, it.qty]);
  if (o.coupon_code) await t.query('update coupons set uses=greatest(uses-1,0) where code=$1', [o.coupon_code]);
  return true;
}

async function holdStock(t, orderId) {
  const items = await t.query('select model_id,size,qty from order_items where order_id=$1', [orderId]);
  for (const it of items) {
    const r = await t.query('update variants set stock=stock-$3 where model_id=$1 and size=$2 and stock>=$3 returning stock', [it.model_id, it.size, it.qty]);
    if (!r.length) return false;
  }
  await t.query('update orders set stock_held=true where id=$1', [orderId]);
  const [o] = await t.query('select coupon_code from orders where id=$1', [orderId]);
  if (o.coupon_code) await t.query('update coupons set uses=uses+1 where code=$1', [o.coupon_code]);
  return true;
}

async function cancelOrder(t, orderId, why) {
  const [o] = await t.query("update orders set status='cancelled' where id=$1 and status='pending_payment' returning id", [orderId]);
  if (o) { await releaseStock(t, orderId); await log(t, orderId, why); }
}

export async function releaseExpired(d) {
  const due = await d.query("select id from orders where status='pending_payment' and stock_held and expires_at < now() limit 50");
  for (const { id } of due) await d.tx(async t => {
    const [o] = await t.query("update orders set status='expired' where id=$1 and status='pending_payment' and expires_at < now() returning id", [id]);
    if (o) { await releaseStock(t, id); await log(t, id, 'Reserva vencida sin pago: stock liberado.'); }
  });
}

// ---------- Pagos ----------
// Se llama con una notificación ya autenticada. Consulta el pago al proveedor y aplica el cambio una sola vez.
export async function processNotification(d, providerName, note) {
  const prov = providerByName(providerName);
  const fresh = await d.query('insert into payment_events(provider,event_key,payment_id) values($1,$2,$3) on conflict do nothing returning event_key', [providerName, note.eventKey, note.paymentId]);
  if (!fresh.length) {
    // Solo es repetida si ya se procesó. Si antes falló la consulta al proveedor, el reintento se vuelve a intentar
    // (applyPayment bloquea el pedido y es idempotente).
    const [seen] = await d.query('select result from payment_events where provider=$1 and event_key=$2', [providerName, note.eventKey]);
    if (seen?.result) return { duplicate: true };
  }
  const payment = await prov.getPayment(d, note.paymentId);
  const result = payment ? await applyPayment(d, providerName, payment) : 'pago_no_encontrado';
  await d.query('update payment_events set result=$3 where provider=$1 and event_key=$2', [providerName, note.eventKey, result]);
  await flushOutbox(d).catch(e => console.error('outbox', e));
  return { duplicate: false, result };
}

export async function applyPayment(d, providerName, p) {
  return d.tx(async t => {
    const [o] = await t.query('select * from orders where id=$1 for update', [p.orderId]);
    if (!o) return 'pedido_desconocido';
    if (o.provider !== providerName) return 'proveedor_distinto';
    const status = p.status;
    if (o.status === 'paid' && status === 'approved') {
      if (o.provider_ref !== p.id || Number(p.amount) > o.total) { await t.query("update orders set review='pago_doble' where id=$1", [o.id]); await log(t, o.id, `Segundo pago aprobado (${p.id}) para un pedido ya pagado: revisar y reembolsar.`); return 'pago_doble'; }
      return 'ya_pagado';
    }
    if (status === 'approved') {
      if (Number(p.amount) !== o.total || p.currency !== 'CLP') {
        await t.query("update orders set review='monto_no_coincide', payment_status=$2 where id=$1", [o.id, status]);
        await log(t, o.id, `Pago ${p.id} aprobado por ${p.amount} ${p.currency}, pero el pedido es ${clp(o.total)}. No se marca como pagado.`);
        return 'monto_no_coincide';
      }
      let review = null;
      if (!o.stock_held && !(await holdStock(t, o.id))) review = 'stock_conflicto';
      await t.query(`update orders set status='paid', payment_status='approved', provider_ref=$2, paid_at=now(), review=coalesce($3,review) where id=$1`, [o.id, p.id, review]);
      await log(t, o.id, `Pago ${p.id} aprobado y verificado con el proveedor.` + (review ? ' ATENCIÓN: el stock ya no alcanzaba; coordinar con el cliente o reembolsar.' : ''));
      await queueConfirmation(t, o.id);
      return 'pagado';
    }
    if (['rejected', 'cancelled'].includes(status)) {
      if (o.status !== 'pending_payment') return 'sin_cambio';
      await t.query("update orders set status='rejected', payment_status=$2 where id=$1", [o.id, status]);
      await releaseStock(t, o.id);
      await log(t, o.id, `Pago ${p.id} ${status === 'rejected' ? 'rechazado' : 'cancelado'}. Stock liberado.`);
      return 'rechazado';
    }
    if (['pending', 'in_process', 'authorized'].includes(status)) {
      if (o.status !== 'pending_payment') return 'sin_cambio';
      await t.query(`update orders set payment_status='pending', expires_at=greatest(expires_at, now() + interval '${PENDING_HOLD_HOURS} hours') where id=$1`, [o.id]);
      await log(t, o.id, `Pago ${p.id} pendiente de confirmación del medio de pago. Reserva extendida.`);
      return 'pendiente';
    }
    if (['refunded', 'charged_back'].includes(status) && o.status === 'paid') {
      await t.query("update orders set status='refunded', payment_status=$2, review='reembolso' where id=$1", [o.id, status]);
      await log(t, o.id, `Pago ${p.id} ${status}. El stock no se repone solo: ajústalo si la camiseta vuelve.`);
      return 'reembolsado';
    }
    return 'sin_cambio';
  });
}

// ---------- Consulta del cliente ----------
const lastCheck = new Map();
export async function orderForCustomer(d, code, token) {
  let [o] = await d.query('select * from orders where code=$1', [String(code ?? '')]);
  if (!o || !token || o.token !== String(token)) throw httpError(404, 'No encontramos ese pedido.');
  // Respaldo del webhook: al volver del pago, se consulta la order directamente a Mercado Pago (máx. cada 5 s).
  if (o.status === 'pending_payment' && o.provider === 'mercadopago' && /^ORD/.test(o.provider_ref || '') && Date.now() - (lastCheck.get(o.id) ?? 0) > 5000) {
    lastCheck.set(o.id, Date.now());
    try {
      const p = await providerByName('mercadopago').getPayment(d, 'order:' + o.provider_ref);
      if (p) { await applyPayment(d, 'mercadopago', p); await flushOutbox(d).catch(() => {}); [o] = await d.query('select * from orders where id=$1', [o.id]); }
    } catch (e) { console.error('consulta Mercado Pago', e.message); }
  }
  const items = await d.query('select model_id,size,qty,unit_price,title from order_items where order_id=$1', [o.id]);
  const [mail] = await d.query("select 1 from outbox where order_id=$1 and kind='confirmacion' and status='enviado' and error is null", [o.id]);
  return { emailSent: Boolean(mail), code: o.code, status: o.status, paymentStatus: o.payment_status, fulfillment: o.fulfillment, tracking: o.tracking,
    items, subtotal: o.subtotal, discount: o.discount, shipping: o.shipping, total: o.total,
    customer: { name: o.customer.name, email: o.customer.email, comuna: o.customer.comuna || '', region: o.customer.region, address: o.customer.address || '', notes: o.customer.notes || '' },
    needsAddress: !hasAddress(o.customer), communes: COMMUNES[o.region] ?? [], addressEditable: addressOpen(o),
    createdAt: o.created_at, paidAt: o.paid_at };
}
