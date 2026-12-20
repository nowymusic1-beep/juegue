'use strict';

const { store } = require('../server/lib/store');
const { send, allow, publicOrder } = require('../server/lib/http');

// Consulta de pedido por id + token. Sin token válido no se devuelve nada.
module.exports = async (req, res) => {
  if (!allow(req, res, ['GET'])) return;
  const id = String(req.query?.id ?? '');
  const token = String(req.query?.t ?? '');
  const order = /^JG[0-9A-F]{8}$/.test(id) ? await store.getOrder(id) : null;
  if (!order || !token || token.length !== 32 || token !== order.token) {
    return send(res, 404, { error: 'NOT_FOUND' });
  }
  send(res, 200, publicOrder(order));
};
