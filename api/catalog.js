'use strict';

const { store } = require('../server/lib/store');
const { send, allow } = require('../server/lib/http');
const { FREE_SHIPPING_ABOVE } = require('../server/lib/config');

module.exports = async (req, res) => {
  if (!allow(req, res, ['GET'])) return;
  const settings = await store.getSettings();
  const inventory = (await store.listInventory()).map(({ model, finish, size, stock }) => ({ model, finish, size, stock }));
  send(res, 200, {
    rates: settings.rates,
    freeShippingAbove: FREE_SHIPPING_ABOVE,
    shippingConfigured: settings.shippingFee !== null,
    inventory,
  });
};
