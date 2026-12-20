'use strict';

function send(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body || '{}'); } catch { return null; }
  }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 64 * 1024) return null;
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { return null; }
}

function allow(req, res, methods) {
  if (methods.includes(req.method)) return true;
  res.setHeader('Allow', methods.join(', '));
  send(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  return false;
}

function publicOrder(o) {
  // Lo que puede ver el cliente con su token. Sin datos internos de stock ni eventos crudos.
  return {
    id: o.id,
    status: o.status,
    createdAt: o.createdAt,
    customerName: o.customer.name,
    lines: o.lines.map((l) => ({ model: l.model, finish: l.finish, size: l.size, qty: l.qty, unit: l.unit, lineTotal: l.lineTotal })),
    subtotal: o.subtotal,
    discount: o.discount,
    shipping: o.shipping,
    total: o.total,
    tracking: o.tracking,
    address: o.address,
    events: o.events.map((e) => ({ at: e.at, status: e.status })),
  };
}

module.exports = { send, readBody, allow, publicOrder };
