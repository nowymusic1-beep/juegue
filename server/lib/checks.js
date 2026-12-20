'use strict';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validateCustomer(c) {
  const errors = {};
  const name = String(c?.name ?? '').trim();
  const email = String(c?.email ?? '').trim();
  const phone = String(c?.phone ?? '').replace(/[\s()+-]/g, '');
  const street = String(c?.street ?? '').trim();
  const comuna = String(c?.comuna ?? '').trim();
  const region = String(c?.region ?? '').trim();
  if (name.length < 3 || name.length > 80) errors.name = 'Ingresa tu nombre completo.';
  if (!EMAIL.test(email) || email.length > 120) errors.email = 'Correo no válido.';
  if (!/^(\+?56)?9\d{8}$/.test(phone) && !/^\d{8,11}$/.test(phone)) errors.phone = 'Teléfono no válido.';
  if (street.length < 5 || street.length > 120) errors.street = 'Ingresa calle y número.';
  if (comuna.length < 2 || comuna.length > 60) errors.comuna = 'Ingresa la comuna.';
  if (region.length < 2 || region.length > 60) errors.region = 'Ingresa la región.';
  const notes = String(c?.notes ?? '').trim().slice(0, 200);
  return {
    ok: Object.keys(errors).length === 0,
    errors,
    value: { customer: { name, email, phone }, address: { street, comuna, region, notes } },
  };
}

module.exports = { validateCustomer };
