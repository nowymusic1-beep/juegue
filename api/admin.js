'use strict';

// Administración protegida con ADMIN_TOKEN (variable de entorno). Sin token configurado, queda cerrada.
const crypto = require('crypto');
const { store } = require('../server/lib/store');
const { send, readBody, allow } = require('../server/lib/http');
const { SIZES, FINISHES, FREE_SHIPPING_ABOVE, persistentStoreReady } = require('../server/lib/config');

function authorized(req) {
  const expected = process.env.ADMIN_TOKEN || '';
  const header = String(req.headers?.authorization ?? '');
  const given = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (expected.length < 24 || given.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

const isInt = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

function parseCsv(text) {
  const rows = [];
  const errors = [];
  String(text ?? '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#') || /^modelo,/i.test(line)) return;
    const [model, finish, size, stock] = line.split(',').map((x) => x.trim());
    const n = Number(stock);
    if (!/^[a-z0-9-]{1,60}$/.test(model) || !FINISHES.includes(finish) || !SIZES.includes(size) || !isInt(n, 0, 100000)) {
      errors.push(`Línea ${i + 1}: ${line}`);
    } else rows.push({ model, finish, size, stock: n });
  });
  return { rows, errors };
}

module.exports = async (req, res) => {
  if (!process.env.ADMIN_TOKEN) return send(res, 503, { error: 'ADMIN_NOT_CONFIGURED' });
  if (!authorized(req)) return send(res, 401, { error: 'UNAUTHORIZED' });
  if (!allow(req, res, ['GET', 'POST'])) return;

  if (req.method === 'GET') {
    const resource = String(req.query?.resource ?? 'overview');
    if (resource === 'inventory') return send(res, 200, { inventory: await store.listInventory(), sizes: SIZES, finishes: FINISHES });
    if (resource === 'settings') return send(res, 200, { ...(await store.getSettings()), freeShippingAbove: FREE_SHIPPING_ABOVE });
    if (resource === 'coupons') return send(res, 200, { coupons: await store.listCoupons() });
    if (resource === 'orders') return send(res, 200, { orders: await store.listOrders() });
    return send(res, 200, { orders: (await store.listOrders()).length, inventory: (await store.listInventory()).length });
  }

  if (!persistentStoreReady()) return send(res, 503, { error: 'STORE_NOT_PERSISTENT' });
  const body = await readBody(req);
  if (!body) return send(res, 400, { error: 'BAD_JSON' });

  switch (body.action) {
    case 'setStock': {
      const model = String(body.model ?? '').trim();
      if (!/^[a-z0-9-]{1,60}$/.test(model) || !FINISHES.includes(body.finish) || !SIZES.includes(body.size) || !isInt(Number(body.stock), 0, 100000)) {
        return send(res, 400, { error: 'BAD_STOCK' });
      }
      await store.setStock({ model, finish: body.finish, size: body.size, stock: Number(body.stock) });
      return send(res, 200, { ok: true });
    }
    case 'bulkStock': {
      const { rows, errors } = parseCsv(body.csv);
      if (errors.length) return send(res, 422, { error: 'CSV_INVALID', errors: errors.slice(0, 20) });
      if (rows.length > 2000) return send(res, 422, { error: 'CSV_TOO_LONG' });
      for (const r of rows) await store.setStock(r);
      return send(res, 200, { ok: true, updated: rows.length });
    }
    case 'settings': {
      const patch = {};
      if (body.rates) {
        const regular = Number(body.rates.regular);
        const thermal = Number(body.rates.thermal);
        if (!isInt(regular, 1, 1000000) || !isInt(thermal, 1, 1000000)) return send(res, 400, { error: 'BAD_RATES' });
        patch.rates = { regular, thermal };
      }
      if (body.shippingFee !== undefined) {
        const fee = body.shippingFee === null || body.shippingFee === '' ? null : Number(body.shippingFee);
        if (fee !== null && !isInt(fee, 0, 1000000)) return send(res, 400, { error: 'BAD_SHIPPING' });
        patch.shippingFee = fee;
      }
      await store.setSettings(patch);
      return send(res, 200, { ok: true });
    }
    case 'coupon': {
      const code = String(body.code ?? '').trim().toUpperCase();
      const percent = Number(body.percent);
      if (!/^[A-Z0-9_-]{3,18}$/.test(code) || !isInt(percent, 1, 100)) return send(res, 400, { error: 'BAD_COUPON' });
      await store.upsertCoupon({ code, percent, active: body.active !== false });
      return send(res, 200, { ok: true });
    }
    case 'deleteCoupon':
      await store.deleteCoupon(String(body.code ?? ''));
      return send(res, 200, { ok: true });
    case 'tracking': {
      const tracking = String(body.tracking ?? '').trim().slice(0, 80);
      if (tracking.length < 4) return send(res, 400, { error: 'BAD_TRACKING' });
      const ok = await store.setTracking(String(body.orderId ?? ''), tracking);
      return send(res, ok ? 200 : 404, { ok });
    }
    default:
      return send(res, 400, { error: 'UNKNOWN_ACTION' });
  }
};
