// Pruebas de punta a punta de la API con base de datos de prueba en memoria (no toca el catálogo real).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { start } from '../scripts/dev-server.mjs';

let server, base, cookie = '';
const SECRET = 'local-test-secret-123456';
const sig = id => crypto.createHmac('sha256', SECRET).update('test-pay.' + id).digest('hex');

async function api(path, { method = 'GET', body, admin = false, headers = {} } = {}) {
  const r = await fetch(base + path, { method, redirect: 'manual', headers: { 'content-type': 'application/json', ...(admin ? { cookie, 'x-juege-admin': '1' } : {}), ...headers }, body: body && JSON.stringify(body) });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data, headers: r.headers };
}
const adm = (action, body) => api('/api/admin?action=' + action, body ? { method: 'POST', body, admin: true } : { admin: true });
const customer = (o = {}) => ({ name: 'Cliente Prueba', email: 'prueba@example.com', phone: '+56911112222', region: 'Metropolitana', comuna: 'Ñuñoa', address: 'Calle Falsa 123', ...o });
const key = () => crypto.randomUUID();

async function pay(redirect, resultado) {
  const u = new URL(redirect);
  const r = await fetch(base + '/api/test-pay', { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ o: u.searchParams.get('o'), s: u.searchParams.get('s'), resultado }) });
  assert.equal(r.status, 303);
  return new URL(r.headers.get('location'));
}
const stockOf = async (model, size) => (await adm('products')).data.products.find(p => p.id === model).sizes.find(s => s.size === size).stock;
const orderByCode = async code => { const list = (await adm('orders')).data.orders; const o = list.find(x => x.code === code); return (await adm('order&id=' + o.id)).data; };

before(async () => {
  server = await start({ port: 0, env: { INSECURE_COOKIES: '1' } });
  base = 'http://localhost:' + server.address().port;
});
after(() => server.close());

test('el panel exige clave', async () => {
  assert.equal((await api('/api/admin?action=orders')).status, 401);
  assert.equal((await api('/api/admin?action=login', { method: 'POST', body: { password: 'mala' } })).status, 401);
  const r = await api('/api/admin?action=login', { method: 'POST', body: { password: 'clave-de-prueba-123' } });
  assert.equal(r.status, 200);
  cookie = r.headers.get('set-cookie').split(';')[0];
  assert.match(r.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  assert.equal((await api('/api/admin?action=product.update', { method: 'POST', body: {}, headers: { cookie } })).status, 403, 'sin cabecera anti-CSRF');
});

test('catálogo sembrado: camisetas de Pasión Fútbol a $19.990, solo tallas disponibles', async () => {
  const cat = (await api('/api/catalog')).data;
  assert.equal(cat.models.filter(m => !m.id.startsWith('nino-')).length, 57);
  assert.equal(cat.models.filter(m => m.id.startsWith('nino-')).length, 23, 'niños con stock');
  assert.deepEqual(cat.models.find(m => m.id === 'nino-247806').sizes, { 8: 1, 10: 1, 12: 1, 14: 1, 16: 1 });
  assert.ok(cat.models.every(m => m.price === 19990));
  const negra = cat.models.find(m => m.id === 'colo-colo-62');
  assert.deepEqual(negra.sizes, { S: 0, M: 1, L: 0, XL: 0, XXL: 0 }, 'Colo-Colo negra solo en M, como en Pasión Fútbol');
  assert.equal(cat.models.find(m => m.id === 'pf-247768').assets.back, 'pf/pf-247768-espalda.webp', 'UC con fotos de Pasión Fútbol');
  assert.equal(cat.zones.find(z => z.region === 'Metropolitana').fee, 3100);
  assert.ok(cat.zones.find(z => z.region === 'Valparaíso').communes.includes('Viña del Mar'));
  assert.ok(!cat.zones.find(z => z.region === 'Valparaíso').communes.includes('Isla de Pascua'));
  assert.match(cat.store.despacho, /49\.990/);
  assert.equal((await adm('product.update', { id: 'colo-colo-62', price: null, active: true })).status, 400, 'no se publica sin precio');
});

test('tarifas Blue Express por zona: 1 camiseta y 2 o más', async () => {
  const q = (items, region) => api('/api/quote', { method: 'POST', body: { items, region } }).then(r => r.data);
  const uno = await q([{ model: 'pf-247768', size: 'M', qty: 1 }], 'Metropolitana');
  assert.equal(uno.shipping, 3100); assert.equal(uno.carrier, 'Blue Express'); assert.equal(uno.total, 23090);
  const dos = await q([{ model: 'pf-247768', size: 'M', qty: 1 }, { model: 'pf-247768', size: 'L', qty: 1 }], 'Magallanes');
  assert.equal(dos.shipping, 9500); assert.equal(dos.total, 49480);
  const tres = await q([{ model: 'pf-247768', size: 'S', qty: 1 }, { model: 'pf-247768', size: 'M', qty: 1 }, { model: 'pf-247768', size: 'L', qty: 1 }], 'Magallanes');
  assert.equal(tres.shipping, 0, '3 camisetas = $59.970 > $49.990');
  const bad = await api('/api/checkout', { method: 'POST', body: { idempotencyKey: key(), items: [{ model: 'pf-247768', size: 'M', qty: 1 }], customer: customer({ comuna: 'Viña del Mar' }) } });
  assert.equal(bad.status, 400); assert.deepEqual(bad.data.fields, ['comuna'], 'la comuna debe ser de la región');
});

test('carga de datos de prueba desde el panel', async () => {
  // Datos de prueba: dos modelos con precios elegidos para probar el umbral de envío.
  assert.equal((await adm('product.update', { id: 'colo-colo-62', price: 59990, active: true, stock: { S: 0, M: 5, L: 1, XL: 0, XXL: 0 } })).status, 200);
  assert.equal((await adm('product.update', { id: 'barcelona-1', price: 59991, active: true, stock: { M: 3 } })).status, 200);
  assert.equal((await adm('shipping.update', { zones: [{ region: 'Metropolitana', fee: 3990, fee_multi: 3990, carrier: 'Blue Express', enabled: true, eta: '1 a 3 días hábiles' }, { region: 'Magallanes', fee: 5200, fee_multi: 9500, carrier: 'Blue Express', enabled: false, eta: '' }] })).status, 200);
  assert.equal((await adm('coupon.save', { code: 'MENOS10MIL', kind: 'amount', value: 10000 })).status, 200);
  const cat = (await api('/api/catalog')).data;
  assert.equal(cat.models.find(m => m.id === 'colo-colo-62').sizes.M, 5);
  assert.equal(cat.models.find(m => m.id === 'colo-colo-62').sizes.S, 0);
});

test('talla agotada: se informa y no se puede pagar', async () => {
  const q = await api('/api/quote', { method: 'POST', body: { items: [{ model: 'colo-colo-62', size: 'S', qty: 1 }] } });
  assert.equal(q.data.problems[0].reason, 'agotado');
  const c = await api('/api/checkout', { method: 'POST', body: { idempotencyKey: key(), items: [{ model: 'colo-colo-62', size: 'S', qty: 1 }], customer: customer() } });
  assert.equal(c.status, 409);
});

test('envío: $49.990 paga despacho y $49.991 es gratis (después de descuentos)', async () => {
  const a = (await api('/api/quote', { method: 'POST', body: { items: [{ model: 'colo-colo-62', size: 'M', qty: 1 }], coupon: 'menos10mil', region: 'Metropolitana' } })).data;
  assert.equal(a.productsTotal, 49990); assert.equal(a.freeShipping, false); assert.equal(a.shipping, 3990); assert.equal(a.total, 53980);
  const b = (await api('/api/quote', { method: 'POST', body: { items: [{ model: 'barcelona-1', size: 'M', qty: 1 }], coupon: 'MENOS10MIL', region: 'Metropolitana' } })).data;
  assert.equal(b.productsTotal, 49991); assert.equal(b.freeShipping, true); assert.equal(b.shipping, 0); assert.equal(b.total, 49991);
  const sinCupon = (await api('/api/quote', { method: 'POST', body: { items: [{ model: 'colo-colo-62', size: 'M', qty: 1 }], region: 'Metropolitana' } })).data;
  assert.equal(sinCupon.shipping, 0, '$59.990 sin cupón supera el umbral');
  const fuera = (await api('/api/quote', { method: 'POST', body: { items: [{ model: 'colo-colo-62', size: 'M', qty: 1 }], region: 'Magallanes' } })).data;
  assert.equal(fuera.total, null, 'región sin despacho habilitado no tiene total');
});

test('el servidor ignora precios del navegador y rechaza un total desactualizado', async () => {
  const r = await api('/api/checkout', { method: 'POST', body: { idempotencyKey: key(), items: [{ model: 'colo-colo-62', size: 'M', qty: 1, price: 1 }], customer: customer(), coupon: 'MENOS10MIL', expectedTotal: 100 } });
  assert.equal(r.status, 409); assert.equal(r.data.total, 53980);
  assert.equal(await stockOf('colo-colo-62', 'M'), 5, 'no se reservó stock');
});

test('pago aprobado: pedido pagado, stock descontado, confirmación en cola, visible en administración', async () => {
  const k = key();
  const c = await api('/api/checkout', { method: 'POST', body: { idempotencyKey: k, items: [{ model: 'colo-colo-62', size: 'M', qty: 1 }], customer: customer(), coupon: 'MENOS10MIL', expectedTotal: 53980 } });
  assert.equal(c.status, 200, JSON.stringify(c.data));
  assert.equal(await stockOf('colo-colo-62', 'M'), 4, 'stock reservado al crear el pedido');
  const again = await api('/api/checkout', { method: 'POST', body: { idempotencyKey: k, items: [{ model: 'colo-colo-62', size: 'M', qty: 1 }], customer: customer(), coupon: 'MENOS10MIL' } });
  assert.equal(again.data.code, c.data.code, 'repetir el envío no crea otro pedido');
  assert.equal(await stockOf('colo-colo-62', 'M'), 4);
  const back = await pay(c.data.redirect, 'aprobar');
  const st = await api('/api/order?code=' + back.searchParams.get('pedido') + '&t=' + back.searchParams.get('t'));
  assert.equal(st.data.status, 'paid'); assert.equal(st.data.total, 53980); assert.equal(st.data.shipping, 3990);
  assert.equal((await api('/api/order?code=' + c.data.code + '&t=malo')).status, 404, 'otro no puede ver el pedido');
  const detail = await orderByCode(c.data.code);
  assert.equal(detail.order.status, 'paid');
  assert.equal(detail.outbox.length, 1); assert.match(detail.outbox[0].body, /Total pagado: \$53\.980/);
  assert.equal(await stockOf('colo-colo-62', 'M'), 4);
});

test('notificación de pago repetida no duplica el pedido ni la confirmación', async () => {
  const c = await api('/api/checkout', { method: 'POST', body: { idempotencyKey: key(), items: [{ model: 'barcelona-1', size: 'M', qty: 1 }], customer: customer({ email: 'dup@example.com' }) } });
  await pay(c.data.redirect, 'aprobar');
  const detail = await orderByCode(c.data.code);
  const paymentId = detail.order.provider_ref;
  const send = (event_id) => api('/api/webhook?provider=test', { method: 'POST', body: { id: paymentId, event_id }, headers: { 'x-test-signature': sig(paymentId) } });
  const first = await send(paymentId + ':0');
  assert.equal(first.data.duplicate, true, 'mismo evento → se descarta');
  const other = await send(paymentId + ':reintento');
  assert.equal(other.data.duplicate, false);
  const after = await orderByCode(c.data.code);
  assert.equal(after.order.status, 'paid'); assert.equal(after.outbox.length, 1);
  assert.equal(await stockOf('barcelona-1', 'M'), 2, 'el stock se descontó una sola vez');
  assert.equal((await api('/api/webhook?provider=test', { method: 'POST', body: { id: paymentId }, headers: { 'x-test-signature': 'falsa' } })).status, 401);
});

test('pago rechazado: stock y cupón liberados', async () => {
  const before = await stockOf('colo-colo-62', 'M');
  const c = await api('/api/checkout', { method: 'POST', body: { idempotencyKey: key(), items: [{ model: 'colo-colo-62', size: 'M', qty: 2 }], customer: customer({ email: 'rech@example.com' }), coupon: 'MENOS10MIL' } });
  assert.equal(await stockOf('colo-colo-62', 'M'), before - 2);
  const back = await pay(c.data.redirect, 'rechazar');
  const st = await api('/api/order?code=' + back.searchParams.get('pedido') + '&t=' + back.searchParams.get('t'));
  assert.equal(st.data.status, 'rejected');
  assert.equal(await stockOf('colo-colo-62', 'M'), before);
  assert.equal((await orderByCode(c.data.code)).outbox.length, 0, 'sin confirmación de compra');
});

test('pago pendiente: el pedido queda esperando con el stock reservado', async () => {
  const before = await stockOf('colo-colo-62', 'L');
  const c = await api('/api/checkout', { method: 'POST', body: { idempotencyKey: key(), items: [{ model: 'colo-colo-62', size: 'L', qty: 1 }], customer: customer({ email: 'pend@example.com' }) } });
  const back = await pay(c.data.redirect, 'pendiente');
  const st = (await api('/api/order?code=' + back.searchParams.get('pedido') + '&t=' + back.searchParams.get('t'))).data;
  assert.equal(st.status, 'pending_payment'); assert.equal(st.paymentStatus, 'pending');
  assert.equal(await stockOf('colo-colo-62', 'L'), before - 1);
  // Otra persona no puede comprar la última unidad reservada.
  const other = await api('/api/checkout', { method: 'POST', body: { idempotencyKey: key(), items: [{ model: 'colo-colo-62', size: 'L', qty: 1 }], customer: customer({ email: 'otro@example.com' }) } });
  assert.equal(other.status, 409);
});

test('compras simultáneas de la última unidad: solo una gana', async () => {
  await adm('product.update', { id: 'barcelona-1', price: 59991, active: true, stock: { XL: 1 } });
  const body = n => ({ method: 'POST', body: { idempotencyKey: key(), items: [{ model: 'barcelona-1', size: 'XL', qty: 1 }], customer: customer({ email: `c${n}@example.com` }) } });
  const rs = await Promise.all([api('/api/checkout', body(1)), api('/api/checkout', body(2)), api('/api/checkout', body(3))]);
  assert.deepEqual(rs.map(r => r.status).sort(), [200, 409, 409]);
  assert.equal(await stockOf('barcelona-1', 'XL'), 0);
});

test('despacho solo para pedidos pagados', async () => {
  const list = (await adm('orders')).data.orders;
  const paid = list.find(o => o.status === 'paid'), pending = list.find(o => o.status === 'pending_payment');
  assert.equal((await adm('order.update', { id: pending.id, fulfillment: 'despachado' })).status, 409);
  assert.equal((await adm('order.update', { id: paid.id, fulfillment: 'despachado', tracking: 'ABC123' })).status, 200);
  assert.equal((await orderByCode(paid.code)).order.tracking, 'ABC123');
});

test('reserva vencida sin pago libera el stock', async () => {
  const before = await stockOf('colo-colo-62', 'M');
  const c = await api('/api/checkout', { method: 'POST', body: { idempotencyKey: key(), items: [{ model: 'colo-colo-62', size: 'M', qty: 1 }], customer: customer({ email: 'vence@example.com', phone: '987654321' }) } });
  assert.equal(await stockOf('colo-colo-62', 'M'), before - 1);
  const { db } = await import('../api/_lib/db.js');
  await (await db()).query("update orders set expires_at=now()-interval '1 minute' where code=$1", [c.data.code]);
  await api('/api/catalog');
  assert.equal(await stockOf('colo-colo-62', 'M'), before);
  const d = await orderByCode(c.data.code);
  assert.equal(d.order.status, 'expired');
  assert.equal(d.order.customer.phone, '+56987654321', 'teléfono normalizado');
});

test('si falla la consulta al proveedor, el reintento del mismo aviso sí confirma el pago', async () => {
  const { db } = await import('../api/_lib/db.js');
  const { processNotification } = await import('../api/_lib/store.js');
  const d = await db();
  const c = await api('/api/checkout', { method: 'POST', body: { idempotencyKey: key(), items: [{ model: 'pf-247768', size: 'S', qty: 1 }], customer: customer({ email: 'caida@example.com' }) } });
  const { order } = await orderByCode(c.data.code);
  await d.query("insert into test_payments(id,order_id,amount,currency,status) values('T-CAIDA',$1,$2,'CLP','approved')", [order.id, order.total]);
  const note = { eventKey: 'T-CAIDA:0', paymentId: 'T-CAIDA' };
  const caido = { ...d, query: (q, p) => q.includes('from test_payments') ? Promise.reject(new Error('proveedor caído')) : d.query(q, p) };
  await assert.rejects(processNotification(caido, 'test', note), /caído/);
  assert.equal((await processNotification(d, 'test', note)).result, 'pagado');
  assert.equal((await processNotification(d, 'test', note)).duplicate, true);
  const st = (await api('/api/order?code=' + c.data.code + '&t=' + c.data.token)).data;
  assert.equal(st.status, 'paid'); assert.equal(st.emailSent, false, 'sin proveedor de correo no se afirma que se envió');
});

test('Orders: el aviso del pago interno no se confunde con un segundo pago', async () => {
  const { db } = await import('../api/_lib/db.js');
  const { applyPayment } = await import('../api/_lib/store.js');
  const mp = await import('../api/_lib/payments/mercadopago.js');
  const d = await db();
  const c = await api('/api/checkout', { method: 'POST', body: { idempotencyKey: key(), items: [{ model: 'pf-247768', size: 'M', qty: 1 }], customer: customer({ email: 'orders@example.com' }) } });
  const { order } = await orderByCode(c.data.code);
  await d.query("update orders set provider='mercadopago', provider_ref='ORDTST9' where id=$1", [order.id]);
  const real = globalThis.fetch;
  let paid = order.total;
  globalThis.fetch = async (url, init) => !String(url).startsWith('https://api.mercadopago.com') ? real(url, init) : new Response(JSON.stringify(url.includes('/v1/orders/')
    ? { id: 'ORDTST9', status: 'processed', status_detail: 'accredited', total_paid_amount: String(paid), total_amount: String(order.total), currency: 'CLP', external_reference: order.id }
    : { id: 998877, status: 'approved', transaction_amount: order.total, currency_id: 'CLP', external_reference: order.id }));
  try {
    assert.equal(await applyPayment(d, 'mercadopago', await mp.getPayment(d, 'order:ORDTST9')), 'pagado');
    assert.equal(await applyPayment(d, 'mercadopago', await mp.getPayment(d, '998877')), 'ya_pagado');
    assert.equal((await orderByCode(c.data.code)).order.review, null);
    paid = order.total * 2;
    assert.equal(await applyPayment(d, 'mercadopago', await mp.getPayment(d, '998877')), 'pago_doble', 'un cobro doble real sí avisa');
  } finally { globalThis.fetch = real; }
});

test('guardar un producto no repone lo vendido mientras se editaba', async () => {
  const save = (stock, stockBase) => adm('product.update', { id: 'pf-247768', title: 'Editada', price: 19990, active: true, stock, stockBase });
  await adm('product.update', { id: 'pf-247768', price: 19990, active: true, stock: { L: 3 } });
  await api('/api/checkout', { method: 'POST', body: { idempotencyKey: key(), items: [{ model: 'pf-247768', size: 'L', qty: 1 }], customer: customer({ email: 'edita@example.com' }) } });
  assert.equal((await save({ L: 3 }, { L: 3 })).status, 200);
  assert.equal(await stockOf('pf-247768', 'L'), 2, 'la talla sin cambios no se toca');
  const choque = await save({ L: 5 }, { L: 3 });
  assert.equal(choque.status, 409); assert.equal(choque.data.stock, 2);
  assert.equal(await stockOf('pf-247768', 'L'), 2);
  assert.equal((await save({ L: 5 }, { L: 2 })).status, 200);
  assert.equal(await stockOf('pf-247768', 'L'), 5);
});

test('un cupón con fecha vale hasta el final de ese día en Chile', async () => {
  const { couponDiscount } = await import('../api/_lib/pricing.js');
  assert.equal((await adm('coupon.save', { code: 'FINDEANO', kind: 'pct', value: 10, expires_at: '2026-12-31' })).status, 200);
  const cup = (await adm('coupons')).data.coupons.find(c => c.code === 'FINDEANO');
  assert.equal(couponDiscount(cup, 20000, new Date('2026-12-31T23:30:00-03:00')).discount, 2000);
  assert.match(couponDiscount(cup, 20000, new Date('2027-01-01T00:00:00-03:00')).error, /vencido/);
  assert.equal((await adm('coupon.save', { code: 'SINFECHA', kind: 'pct', value: 10, expires_at: null })).status, 200);
  assert.equal((await adm('coupons')).data.coupons.find(c => c.code === 'SINFECHA').expires_at, null);
  assert.equal((await adm('coupon.save', { code: 'MALA', kind: 'pct', value: 10, expires_at: 'mañana' })).status, 400);
});

test('un arranque con la base ya sembrada no repite la siembra de niños', async () => {
  const { db, setDb } = await import('../api/_lib/db.js');
  const real = await db();
  let writes = 0;
  const count = c => ({ ...c, query: (text, params) => { if (/^insert|^update/i.test(text)) writes++; return c.query(text, params); } });
  setDb({ ...count(real), tx: fn => real.tx(t => fn(count(t))) });
  try { await db(); } finally { setDb(real); await db(); }
  assert.equal(writes, 0);
  assert.equal((await api('/api/catalog')).status, 200);
});

test('dirección después de pagar: se paga sin dirección, se completa con el enlace del pedido y el panel la exige para despachar', async () => {
  const sinDir = customer({ email: 'despues@example.com', comuna: '', address: '' });
  const c = await api('/api/checkout', { method: 'POST', body: { idempotencyKey: key(), items: [{ model: 'pf-247768', size: 'XL', qty: 1 }], customer: sinDir }, headers: { 'x-forwarded-for': '10.9.9.9' } });
  assert.equal(c.status, 200, JSON.stringify(c.data));
  const back = await pay(c.data.redirect, 'aprobar');
  const code = back.searchParams.get('pedido'), t = back.searchParams.get('t');
  let st = (await api('/api/order?code=' + code + '&t=' + t)).data;
  assert.equal(st.status, 'paid'); assert.equal(st.needsAddress, true); assert.equal(st.addressEditable, true);
  let o = await orderByCode(code);
  assert.match(o.outbox[0].body, /Falta tu dirección/);
  assert.equal((await adm('orders')).data.orders.find(x => x.code === code).needsAddress, true);
  assert.equal((await adm('summary')).data.noAddress >= 1, true);
  assert.equal((await adm('order.update', { id: o.order.id, fulfillment: 'despachado' })).status, 409, 'sin dirección no se despacha');
  // token malo, comuna de otra región
  assert.equal((await api('/api/order?code=' + code + '&t=malo', { method: 'POST', body: { comuna: 'Ñuñoa', address: 'Calle 1' } })).status, 404);
  const mala = await api('/api/order?code=' + code + '&t=' + t, { method: 'POST', body: { comuna: 'Viña del Mar', address: 'Calle 1' } });
  assert.equal(mala.status, 400); assert.deepEqual(mala.data.fields, ['comuna']);
  const ok = await api('/api/order?code=' + code + '&t=' + t, { method: 'POST', body: { comuna: 'Ñuñoa', address: 'Av. Irarrázaval 1234, depto 5', notes: 'Timbre 5' } });
  assert.equal(ok.status, 200);
  st = (await api('/api/order?code=' + code + '&t=' + t)).data;
  assert.equal(st.needsAddress, false); assert.equal(st.customer.comuna, 'Ñuñoa');
  o = await orderByCode(code);
  assert.equal(o.order.customer.address, 'Av. Irarrázaval 1234, depto 5'); assert.equal(o.order.shipping, c.data.total - o.order.subtotal + o.order.discount);
  assert.ok(o.log.some(l => /completó la dirección/.test(l.msg)));
  assert.equal((await adm('order.update', { id: o.order.id, fulfillment: 'despachado', tracking: 'BX123' })).status, 200);
  assert.equal((await api('/api/order?code=' + code + '&t=' + t, { method: 'POST', body: { comuna: 'Ñuñoa', address: 'Otra 99' } })).status, 409, 'ya despachado no se cambia');
});

test('sin región no se puede pagar (el envío depende de ella)', async () => {
  const c = await api('/api/checkout', { method: 'POST', body: { idempotencyKey: key(), items: [{ model: 'pf-247768', size: 'XL', qty: 1 }], customer: customer({ email: 'sinregion@example.com', region: '', comuna: '', address: '' }) } });
  assert.equal(c.status, 400); assert.deepEqual(c.data.fields, ['region']);
});
