import { handler, send, body, query } from './_lib/http.js';
import { db } from './_lib/db.js';
import { login, logoutCookie, requireAdmin } from './_lib/auth.js';
import { run } from './_lib/admin.js';

export default handler(['GET', 'POST'], async (req, res) => {
  const q = query(req), action = q.action;
  const input = req.method === 'POST' ? await body(req) : {};
  const d = await db();
  if (action === 'login' && req.method === 'POST') return send(res, 200, { ok: true }, { 'Set-Cookie': await login(d, req, input.password) });
  if (action === 'logout') return send(res, 200, { ok: true }, { 'Set-Cookie': logoutCookie() });
  requireAdmin(req);
  const reads = ['summary', 'metrics', 'orders', 'order', 'products', 'shipping', 'coupons', 'store', 'session'];
  if (action === 'session') return send(res, 200, { ok: true });
  if (reads.includes(action) !== (req.method === 'GET')) return send(res, 405, { error: 'Método no permitido.' });
  send(res, 200, await run(d, action, input, q));
});
