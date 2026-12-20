'use strict';

const { send, readBody, allow } = require('../server/lib/http');
const { buildQuote, ValidationError } = require('../server/lib/quote');

module.exports = async (req, res) => {
  if (!allow(req, res, ['POST'])) return;
  const body = await readBody(req);
  if (!body) return send(res, 400, { error: 'BAD_JSON' });
  try {
    send(res, 200, await buildQuote(body));
  } catch (e) {
    if (e instanceof ValidationError) return send(res, 400, { error: e.code, message: e.message });
    throw e;
  }
};
