import * as test from './test.js';
import * as mercadopago from './mercadopago.js';

const providers = { test, mercadopago };

// Devuelve el proveedor activo o null si los pagos no deben funcionar en este entorno.
export function activeProvider() {
  const name = process.env.PAYMENT_PROVIDER;
  const production = process.env.VERCEL_ENV === 'production';
  if (!name || !providers[name]) return null;
  if (name === 'test' && production) return null; // el simulador jamás corre en producción
  if (production && process.env.STORE_LIVE !== 'true') return null; // cobros reales solo con aprobación explícita
  if (!providers[name].configured()) return null;
  return providers[name];
}
export const provider = name => providers[name];
export function paymentsReason() {
  const name = process.env.PAYMENT_PROVIDER;
  if (!name) return 'No hay proveedor de pago configurado (PAYMENT_PROVIDER).';
  if (!providers[name]) return 'Proveedor de pago desconocido: ' + name;
  if (process.env.VERCEL_ENV === 'production' && name === 'test') return 'El simulador de pagos no funciona en producción.';
  if (process.env.VERCEL_ENV === 'production' && process.env.STORE_LIVE !== 'true') return 'Cobros reales desactivados hasta aprobar el lanzamiento (STORE_LIVE).';
  if (!providers[name].configured()) return 'Faltan credenciales de ' + name + '.';
  return '';
}
