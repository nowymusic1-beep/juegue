// Configuración pública de la tienda (sin secretos).
const { config, json } = require('./_lib/shop');
module.exports = (req, res) => {
  const c = config();
  json(res, 200, { whatsapp: c.whatsapp, prices: c.prices, shippingFee: c.shippingFee, freeShipAbove: c.freeShipAbove, onlinePayment: c.onlinePayment, adminEnabled: c.adminEnabled });
};
