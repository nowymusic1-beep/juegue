'use strict';

// Reglas de negocio centralizadas. Todo el dinero va en CLP enteros.
const SIZES = ['S', 'M', 'L', 'XL', 'XXL'];
const FINISHES = ['regular', 'thermal'];
const MAX_QTY = 99;

// Precios por defecto (CLP). Se pueden cambiar desde administración y viven en el servidor.
const DEFAULT_RATES = { regular: 20000, thermal: 25000 };

// Envío gratis solo si el neto (productos después de descuentos) SUPERA este monto.
const FREE_SHIPPING_ABOVE = 49990;

const isProduction = () => (process.env.VERCEL_ENV || process.env.NODE_ENV) === 'production';

function envShippingFee() {
  const raw = process.env.SHIPPING_FEE_CLP;
  if (raw === undefined || raw === '') return null; // sin tarifa aprobada: no se cobra envío inventado
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

// El almacenamiento en memoria no se comparte entre instancias de Vercel. En producción
// solo se abre la venta cuando hay una base de datos persistente (PERSISTENT_STORE=1).
const persistentStoreReady = () => !isProduction() || process.env.PERSISTENT_STORE === '1';

module.exports = {
  persistentStoreReady,
  SIZES,
  FINISHES,
  MAX_QTY,
  DEFAULT_RATES,
  FREE_SHIPPING_ABOVE,
  isProduction,
  envShippingFee,
};
