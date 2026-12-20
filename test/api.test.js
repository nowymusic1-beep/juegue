'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../scripts/dev-server');

// Entorno de prueba: sandbox, tarifa de envío fijada y token de administración.
process.env.PAYMENT_PROVIDER = 'sandbox';
process.env.SHIPPING_FEE_CLP = '4990';
process.env.ADMIN_TOKEN = 'test-admin-token-0000000000000000000000';
process.env.NODE_ENV = 'test';

const { store } = require('../server/lib/store');
const { computeQuote, normalizeLines } = require('../server/lib/pricing');

let server, base;
test.before(async () => {
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
test.after(() => server.close());
test.beforeEach(() => store._reset());

const call = async (method, path, body, headers = {}) => {
  const r = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
};
const admin = (method, path, body) => call(method, path, body, { Authorization: 'Bearer ' + process.env.ADMIN_TOKEN });

const KEY = (n = 'a') => ('clave-prueba-' + n).padEnd(24, 'x');
const CUSTOMER = { name: 'Cliente Prueba', email: 'prueba@example.com', phone: '912345678', street: 'Calle Falsa 123', comuna: 'Santiago', region: 'Metropolitana' };
const LINE = { model: 'colo-colo-22', finish: 'regular', size: 'M', qty: 1 };

async function stock(model, finish, size, qty) {
  await admin('POST', '/api/admin', { action: 'setStock', model, finish, size, stock: qty });
}

// ---------- reglas de precio puras ----------

test('envío gratis solo si el neto supera $49.990', () => {
  const rates = { regular: 20000, thermal: 25000 };
  const q = (qty) => computeQuote({ lines: normalizeLines([{ ...LINE, qty }]), rates, coupon: null, shippingFee: 4990 });
  // 2 x 20.000 = 40.000 → paga envío
  assert.equal(q(2).freeShipping, false);
  assert.equal(q(2).total, 44990);
  // 3 x 20.000 = 60.000 → gratis
  assert.equal(q(3).freeShipping, true);
  assert.equal(q(3).total, 60000);
});

test('borde: neto de $49.990 paga envío y $49.991 no', () => {
  const rates = { regular: 49990, thermal: 25000 };
  const line = normalizeLines([LINE]);
  const at = computeQuote({ lines: line, rates, coupon: null, shippingFee: 4990 });
  assert.equal(at.net, 49990);
  assert.equal(at.freeShipping, false);
  assert.equal(at.total, 54980);

  const over = computeQuote({ lines: line, rates: { ...rates, regular: 49991 }, coupon: null, shippingFee: 4990 });
  assert.equal(over.freeShipping, true);
  assert.equal(over.total, 49991);
});

test('el descuento se aplica antes de evaluar el envío gratis', () => {
  // Subtotal 50.000, cupón 10% → neto 45.000 → paga envío aunque el subtotal supere el umbral
  const q = computeQuote({
    lines: normalizeLines([{ ...LINE, qty: 1 }]),
    rates: { regular: 50000, thermal: 25000 },
    coupon: { code: 'DIEZ', percent: 10, active: true },
    shippingFee: 4990,
  });
  assert.equal(q.discount, 5000);
  assert.equal(q.net, 45000);
  assert.equal(q.freeShipping, false);
  assert.equal(q.total, 49990);
});

test('sin tarifa de envío aprobada el total queda sin cerrar', () => {
  const q = computeQuote({ lines: normalizeLines([LINE]), rates: { regular: 20000, thermal: 25000 }, coupon: null, shippingFee: null });
  assert.equal(q.total, null);
  assert.equal(q.shippingConfigured, false);
});

test('valores que llegan del cliente se validan', () => {
  assert.throws(() => normalizeLines([{ ...LINE, qty: 0 }]));
  assert.throws(() => normalizeLines([{ ...LINE, size: 'XXXL' }]));
  assert.throws(() => normalizeLines([{ ...LINE, finish: 'gratis' }]));
  assert.throws(() => normalizeLines([]));
});

// ---------- API ----------

test('cotización ignora cualquier precio enviado por el cliente', async () => {
  await stock('colo-colo-22', 'regular', 'M', 5);
  const r = await call('POST', '/api/quote', { items: [{ ...LINE, price: 1, unit: 1 }] });
  assert.equal(r.status, 200);
  assert.equal(r.body.lines[0].unit, 20000);
  assert.equal(r.body.subtotal, 20000);
});

test('talla agotada: la cotización lo marca y el checkout lo rechaza', async () => {
  await stock('colo-colo-22', 'regular', 'M', 0);
  const q = await call('POST', '/api/quote', { items: [LINE] });
  assert.equal(q.body.inStock, false);
  assert.equal(q.body.stock[0].available, 0);

  const c = await call('POST', '/api/checkout', { idempotencyKey: KEY('agotada'), items: [LINE], customer: CUSTOMER });
  assert.equal(c.status, 409);
  assert.equal(c.body.error, 'OUT_OF_STOCK');
  assert.equal((await store.getStock('colo-colo-22', 'regular', 'M')), 0);
});

test('stock inexistente no se inventa: una talla sin cargar está agotada', async () => {
  const q = await call('POST', '/api/quote', { items: [{ ...LINE, size: 'XL' }] });
  assert.equal(q.body.inStock, false);
});

test('checkout reserva stock una sola vez y no crea pedidos duplicados', async () => {
  await stock('colo-colo-22', 'regular', 'M', 2);
  const body = { idempotencyKey: KEY('dup'), items: [{ ...LINE, qty: 2 }], customer: CUSTOMER };
  const first = await call('POST', '/api/checkout', body);
  assert.equal(first.status, 201);
  assert.equal(await store.getStock('colo-colo-22', 'regular', 'M'), 0);

  const again = await call('POST', '/api/checkout', body);
  assert.equal(again.status, 200);
  assert.equal(again.body.duplicate, true);
  assert.equal(again.body.orderId, first.body.orderId);
  assert.equal(await store.getStock('colo-colo-22', 'regular', 'M'), 0, 'no vuelve a descontar');
  assert.equal((await store.listOrders()).length, 1);
});

test('dos compras simultáneas no venden más stock del disponible', async () => {
  await stock('colo-colo-22', 'regular', 'M', 1);
  const mk = (n) => call('POST', '/api/checkout', { idempotencyKey: KEY('race' + n), items: [LINE], customer: CUSTOMER });
  const results = await Promise.all([mk(1), mk(2), mk(3)]);
  const ok = results.filter((r) => r.status === 201).length;
  assert.equal(ok, 1);
  assert.equal(await store.getStock('colo-colo-22', 'regular', 'M'), 0);
});

test('checkout sin cliente válido o sin clave de compra falla sin reservar', async () => {
  await stock('colo-colo-22', 'regular', 'M', 3);
  const noKey = await call('POST', '/api/checkout', { items: [LINE], customer: CUSTOMER });
  assert.equal(noKey.status, 400);
  const badCustomer = await call('POST', '/api/checkout', { idempotencyKey: KEY('bad'), items: [LINE], customer: { ...CUSTOMER, email: 'no-es-correo' } });
  assert.equal(badCustomer.status, 422);
  assert.equal(await store.getStock('colo-colo-22', 'regular', 'M'), 3);
});

test('sin proveedor de pago no se cobra ni se crea pedido', async () => {
  await stock('colo-colo-22', 'regular', 'M', 3);
  const prev = process.env.PAYMENT_PROVIDER;
  process.env.PAYMENT_PROVIDER = '';
  try {
    const r = await call('POST', '/api/checkout', { idempotencyKey: KEY('nopay'), items: [LINE], customer: CUSTOMER });
    assert.equal(r.status, 503);
    assert.equal(r.body.error, 'PAYMENT_NOT_CONFIGURED');
    assert.equal(await store.getStock('colo-colo-22', 'regular', 'M'), 3);
    assert.equal((await store.listOrders()).length, 0);
  } finally {
    process.env.PAYMENT_PROVIDER = prev;
  }
});

test('sandbox en producción queda desactivado', async () => {
  const prevEnv = process.env.VERCEL_ENV;
  process.env.VERCEL_ENV = 'production';
  try {
    const r = await call('GET', '/api/payments/sandbox?p=x');
    assert.equal(r.status, 404);
  } finally {
    process.env.VERCEL_ENV = prevEnv;
  }
});

async function placeOrder(n, qty = 1) {
  await stock('colo-colo-22', 'regular', 'M', 10);
  const r = await call('POST', '/api/checkout', { idempotencyKey: KEY('ord' + n), items: [{ ...LINE, qty }], customer: CUSTOMER });
  assert.equal(r.status, 201);
  const pay = await call('GET', '/api/payments/sandbox?p=' + encodeURIComponent(r.body.paymentUrl.split('p=')[1]));
  return { ...r.body, paymentId: pay.body.paymentId };
}

const setPayment = (paymentId, result) => call('POST', '/api/payments/sandbox', { paymentId, result });
const notify = (paymentId) => call('POST', '/api/payments/notify', { paymentId, type: 'payment' });

test('pago aprobado: el servidor verifica y marca el pedido pagado', async () => {
  const o = await placeOrder('ok');
  assert.equal((await call('GET', `/api/orders?id=${o.orderId}&t=${o.token}`)).body.status, 'pending_payment');
  await setPayment(o.paymentId, 'approved');
  const n = await notify(o.paymentId);
  assert.equal(n.body.applied, true);
  const order = (await call('GET', `/api/orders?id=${o.orderId}&t=${o.token}`)).body;
  assert.equal(order.status, 'paid');
  assert.equal(await store.getStock('colo-colo-22', 'regular', 'M'), 9, 'el stock se mantiene descontado');
});

test('pago rechazado: libera el stock y no se puede pagar después', async () => {
  const o = await placeOrder('rej');
  assert.equal(await store.getStock('colo-colo-22', 'regular', 'M'), 9);
  await setPayment(o.paymentId, 'rejected');
  const n = await notify(o.paymentId);
  assert.equal(n.body.orderStatus, 'rejected');
  assert.equal(await store.getStock('colo-colo-22', 'regular', 'M'), 10);
  const order = (await call('GET', `/api/orders?id=${o.orderId}&t=${o.token}`)).body;
  assert.equal(order.status, 'rejected');
  // Reintento con la misma clave: no se reutiliza un pedido rechazado
  const retry = await call('POST', '/api/checkout', { idempotencyKey: KEY('ordrej'), items: [LINE], customer: CUSTOMER });
  assert.equal(retry.status, 409);
  assert.equal(retry.body.error, 'ORDER_NOT_PAYABLE');
});

test('pago pendiente: el pedido queda reservado y espera confirmación', async () => {
  const o = await placeOrder('pen');
  await setPayment(o.paymentId, 'pending');
  const n = await notify(o.paymentId);
  assert.equal(n.body.orderStatus, 'pending_payment');
  assert.equal(n.body.applied, false, 'pendiente sobre pendiente no cambia nada');
  assert.equal(await store.getStock('colo-colo-22', 'regular', 'M'), 9, 'sigue reservado');
  // Luego se aprueba
  await setPayment(o.paymentId, 'approved');
  assert.equal((await notify(o.paymentId)).body.applied, true);
});

test('notificación repetida no duplica efectos', async () => {
  const o = await placeOrder('rep');
  await setPayment(o.paymentId, 'approved');
  const first = await notify(o.paymentId);
  const second = await notify(o.paymentId);
  const third = await notify(o.paymentId);
  assert.equal(first.body.applied, true);
  assert.equal(second.body.applied, false);
  assert.equal(third.body.applied, false);
  assert.equal((await store.listOrders())[0].events.length, 2, 'solo pendiente y pagado');
});

test('un pago rechazado repetido no vuelve a liberar stock', async () => {
  const o = await placeOrder('relrep');
  await setPayment(o.paymentId, 'rejected');
  await notify(o.paymentId);
  await notify(o.paymentId);
  assert.equal(await store.getStock('colo-colo-22', 'regular', 'M'), 10);
});

test('una notificación no altera un pedido ya pagado', async () => {
  const o = await placeOrder('nofinal');
  await setPayment(o.paymentId, 'approved');
  await notify(o.paymentId);
  await setPayment(o.paymentId, 'rejected');
  const late = await notify(o.paymentId);
  assert.equal(late.body.applied, false);
  assert.equal((await call('GET', `/api/orders?id=${o.orderId}&t=${o.token}`)).body.status, 'paid');
  assert.equal(await store.getStock('colo-colo-22', 'regular', 'M'), 9);
});

test('consulta de pedido exige el token correcto', async () => {
  const o = await placeOrder('tok');
  assert.equal((await call('GET', `/api/orders?id=${o.orderId}&t=${'0'.repeat(32)}`)).status, 404);
  assert.equal((await call('GET', `/api/orders?id=${o.orderId}`)).status, 404);
});

test('cupón inválido bloquea el checkout y cupón válido descuenta', async () => {
  await stock('colo-colo-22', 'regular', 'M', 5);
  const bad = await call('POST', '/api/checkout', { idempotencyKey: KEY('cup-bad'), items: [LINE], coupon: 'NOEXISTE', customer: CUSTOMER });
  assert.equal(bad.status, 422);
  assert.equal(bad.body.error, 'COUPON_INVALID');

  await admin('POST', '/api/admin', { action: 'coupon', code: 'veinte', percent: 20 });
  const q = await call('POST', '/api/quote', { items: [LINE], coupon: 'VEINTE' });
  assert.equal(q.body.discount, 4000);
  assert.equal(q.body.total, 16000 + 4990);
});

test('administración exige token y rechaza sin configuración', async () => {
  assert.equal((await call('GET', '/api/admin?resource=orders')).status, 401);
  assert.equal((await call('GET', '/api/admin?resource=orders', null, { Authorization: 'Bearer nope' })).status, 401);
  const r = await admin('GET', '/api/admin?resource=orders');
  assert.equal(r.status, 200);
});

test('carga masiva de stock valida el CSV completo', async () => {
  const bad = await admin('POST', '/api/admin', { action: 'bulkStock', csv: 'modelo,terminacion,talla,stock\ncolo-colo-22,regular,M,5\ncolo-colo-22,regular,XXXL,5' });
  assert.equal(bad.status, 422);
  assert.equal(await store.getStock('colo-colo-22', 'regular', 'M'), 0, 'no carga nada si hay errores');
  const ok = await admin('POST', '/api/admin', { action: 'bulkStock', csv: 'modelo,terminacion,talla,stock\ncolo-colo-22,regular,M,5\ncolo-colo-22,thermal,L,2' });
  assert.equal(ok.body.updated, 2);
});

test('admin marca el pedido como enviado con seguimiento', async () => {
  const o = await placeOrder('ship');
  await setPayment(o.paymentId, 'approved');
  await notify(o.paymentId);
  const r = await admin('POST', '/api/admin', { action: 'tracking', orderId: o.orderId, tracking: 'BX123456789' });
  assert.equal(r.body.ok, true);
  const order = (await call('GET', `/api/orders?id=${o.orderId}&t=${o.token}`)).body;
  assert.equal(order.status, 'shipped');
  assert.equal(order.tracking, 'BX123456789');
});

test('misma clave con carrito distinto no devuelve el pedido anterior', async () => {
  await stock('colo-colo-22', 'regular', 'M', 10);
  const first = await call('POST', '/api/checkout', { idempotencyKey: KEY('reuse'), items: [LINE], customer: CUSTOMER });
  assert.equal(first.status, 201);
  const other = await call('POST', '/api/checkout', { idempotencyKey: KEY('reuse'), items: [{ ...LINE, qty: 2 }], customer: CUSTOMER });
  assert.equal(other.status, 409);
  assert.equal(other.body.error, 'KEY_REUSED');
  assert.equal(await store.getStock('colo-colo-22', 'regular', 'M'), 9, 'solo se descontó el primer pedido');
});

test('en producción sin almacenamiento persistente no se vende ni se modifica inventario', async () => {
  await stock('colo-colo-22', 'regular', 'M', 3);
  const prevEnv = process.env.VERCEL_ENV, prevPersist = process.env.PERSISTENT_STORE;
  process.env.VERCEL_ENV = 'production';
  delete process.env.PERSISTENT_STORE;
  try {
    const c = await call('POST', '/api/checkout', { idempotencyKey: KEY('prod'), items: [LINE], customer: CUSTOMER });
    assert.equal(c.status, 503);
    assert.equal(c.body.error, 'STORE_NOT_PERSISTENT');
    const a = await call('POST', '/api/admin', { action: 'setStock', model: 'colo-colo-22', finish: 'regular', size: 'M', stock: 99 }, { Authorization: 'Bearer ' + process.env.ADMIN_TOKEN });
    assert.equal(a.status, 503);
    assert.equal(await store.getStock('colo-colo-22', 'regular', 'M'), 3);
  } finally {
    process.env.VERCEL_ENV = prevEnv;
    if (prevPersist !== undefined) process.env.PERSISTENT_STORE = prevPersist;
  }
});
