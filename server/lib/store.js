'use strict';

// Capa de datos. Esta implementación es EN MEMORIA: sirve para desarrollo y pruebas,
// pero en Vercel cada instancia tiene su propia memoria, así que NO es válida para vender.
// Antes del lanzamiento hay que reemplazarla por una base de datos persistente con la
// misma interfaz (mismos métodos, mismas garantías de atomicidad en reserveStock).
const crypto = require('crypto');
const { DEFAULT_RATES, envShippingFee } = require('./config');

const FINAL = new Set(['paid', 'rejected', 'cancelled', 'shipped']);

function createMemoryStore() {
  const inventory = new Map(); // key: model|finish|size -> { model, finish, size, stock }
  const orders = new Map(); // id -> order
  const idempotency = new Map(); // idempotencyKey -> orderId
  const coupons = new Map(); // CODE -> { code, percent, active }
  const settings = { rates: { ...DEFAULT_RATES }, shippingFee: envShippingFee() };
  const payments = new Map(); // provider payment id -> { orderId, status }
  const notifications = new Set(); // ids de notificaciones ya procesadas

  const keyOf = (model, finish, size) => `${model}|${finish}|${size}`;
  const nowIso = () => new Date().toISOString();

  return {
    // ---------- inventario ----------
    async listInventory() {
      return [...inventory.values()].map((r) => ({ ...r }));
    },
    async setStock({ model, finish, size, stock }) {
      if (!Number.isInteger(stock) || stock < 0 || stock > 100000) throw new Error('Stock no válido.');
      inventory.set(keyOf(model, finish, size), { model, finish, size, stock });
    },
    async getStock(model, finish, size) {
      return inventory.get(keyOf(model, finish, size))?.stock ?? 0;
    },
    // Descuenta todas las líneas o no descuenta ninguna. Devuelve las líneas sin stock.
    async reserveStock(lines) {
      const need = new Map();
      for (const l of lines) {
        const k = keyOf(l.model, l.finish, l.size);
        need.set(k, (need.get(k) ?? 0) + l.qty);
      }
      const short = [];
      for (const [k, qty] of need) {
        const available = inventory.get(k)?.stock ?? 0;
        if (available < qty) short.push({ key: k, requested: qty, available });
      }
      if (short.length) return { ok: false, short };
      for (const [k, qty] of need) inventory.get(k).stock -= qty;
      return { ok: true };
    },
    async releaseStock(lines) {
      for (const l of lines) {
        const row = inventory.get(keyOf(l.model, l.finish, l.size));
        if (row) row.stock += l.qty;
      }
    },

    // ---------- pedidos ----------
    // Crea el pedido y reserva stock en una sola operación. Si la clave de idempotencia
    // ya existe, devuelve el pedido anterior sin reservar nada.
    async placeOrder({ idempotencyKey, order }) {
      if (idempotency.has(idempotencyKey)) {
        return { order: orders.get(idempotency.get(idempotencyKey)), duplicate: true };
      }
      if (!order) throw new Error('order requerido');
      const reserved = await this.reserveStock(order.lines);
      if (!reserved.ok) return { error: 'OUT_OF_STOCK', short: reserved.short };
      const id = 'JG' + crypto.randomBytes(4).toString('hex').toUpperCase();
      const token = crypto.randomBytes(16).toString('hex');
      const record = {
        ...order,
        id,
        token,
        status: 'pending_payment',
        stockReleased: false,
        paymentId: null,
        tracking: null,
        createdAt: nowIso(),
        events: [{ at: nowIso(), status: 'pending_payment' }],
      };
      orders.set(id, record);
      idempotency.set(idempotencyKey, id);
      return { order: record, duplicate: false };
    },
    async findOrderByKey(idempotencyKey) {
      const id = idempotency.get(idempotencyKey);
      return id ? orders.get(id) ?? null : null;
    },
    async getOrder(id) {
      return orders.get(id) ?? null;
    },
    async listOrders() {
      return [...orders.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    },
    async attachPayment(id, paymentId, paymentUrl) {
      const o = orders.get(id);
      if (o) {
        o.paymentId = paymentId;
        o.paymentUrl = paymentUrl;
      }
    },
    // Aplica un estado de pago de forma idempotente. Devuelve false si no cambió nada.
    async transitionOrder(id, status, note) {
      const o = orders.get(id);
      if (!o) return { changed: false, reason: 'NOT_FOUND' };
      if (o.status === status) return { changed: false, reason: 'SAME_STATUS' };
      if (FINAL.has(o.status) && status !== 'shipped') return { changed: false, reason: 'FINAL_STATUS' };
      o.status = status;
      o.events.push({ at: nowIso(), status, note: note ?? null });
      if (status === 'rejected' || status === 'cancelled') {
        if (!o.stockReleased) {
          await this.releaseStock(o.lines);
          o.stockReleased = true;
        }
      }
      return { changed: true };
    },
    async setTracking(id, tracking) {
      const o = orders.get(id);
      if (!o) return false;
      o.tracking = tracking;
      if (o.status === 'paid') {
        o.status = 'shipped';
        o.events.push({ at: nowIso(), status: 'shipped', note: tracking });
      }
      return true;
    },

    // ---------- cupones y ajustes ----------
    async listCoupons() {
      return [...coupons.values()].map((c) => ({ ...c }));
    },
    async upsertCoupon({ code, percent, active }) {
      const c = String(code).toUpperCase();
      coupons.set(c, { code: c, percent, active });
    },
    async deleteCoupon(code) {
      coupons.delete(String(code).toUpperCase());
    },
    async getCoupon(code) {
      if (!code) return null;
      const c = coupons.get(String(code).trim().toUpperCase());
      return c ? { ...c } : null;
    },
    async getSettings() {
      return { rates: { ...settings.rates }, shippingFee: settings.shippingFee };
    },
    async setSettings(patch) {
      if (patch.rates) settings.rates = { ...settings.rates, ...patch.rates };
      if (patch.shippingFee !== undefined) settings.shippingFee = patch.shippingFee;
    },

    // ---------- pagos ----------
    async savePayment(id, data) {
      payments.set(id, { ...data });
    },
    async getPayment(id) {
      const p = payments.get(id);
      return p ? { ...p } : null;
    },
    async setPaymentStatus(id, status) {
      const p = payments.get(id);
      if (p) p.status = status;
    },
    // Marca una notificación como procesada. Devuelve false si ya se había procesado.
    async markNotification(notificationId) {
      if (notifications.has(notificationId)) return false;
      notifications.add(notificationId);
      return true;
    },

    // Solo para pruebas.
    _reset() {
      inventory.clear();
      orders.clear();
      idempotency.clear();
      coupons.clear();
      payments.clear();
      notifications.clear();
      settings.rates = { ...DEFAULT_RATES };
      settings.shippingFee = envShippingFee();
    },
  };
}

// Instancia compartida por proceso.
const store = createMemoryStore();

module.exports = { store, createMemoryStore };
