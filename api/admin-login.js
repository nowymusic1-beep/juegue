// Inicia la sesión del panel de administración con la clave ADMIN_PASSWORD.
const { config, passwordOk, signAdmin, json } = require('./_lib/shop');
module.exports = async (req, res) => {
  if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido.' });
  if (!config().adminEnabled) return json(res, 503, { error: 'El panel no tiene clave configurada.' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  await new Promise(r => setTimeout(r, 600)); // frena intentos seguidos
  if (!passwordOk(body && body.password)) return json(res, 401, { error: 'Clave incorrecta.' });
  json(res, 200, { token: signAdmin() });
};
