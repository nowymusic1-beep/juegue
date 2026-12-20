// Notificaciones de pago. Se autentica la firma, se deduplica el evento y se consulta el pago al proveedor.
import { handler, send, body, query, httpError } from './_lib/http.js';
import { db } from './_lib/db.js';
import { processNotification } from './_lib/store.js';
import { provider } from './_lib/payments/index.js';

export default handler(['POST'], async (req, res) => {
  const q = query(req), name = q.provider, prov = provider(name);
  if (!prov || !prov.configured() || (name === 'test' && process.env.VERCEL_ENV === 'production')) throw httpError(404, 'Proveedor no habilitado.');
  const note = prov.parseWebhook(req, await body(req), q);
  if (!note) return send(res, 200, { ignored: true });
  const r = await processNotification(await db(), name, note);
  send(res, 200, { ok: true, duplicate: r.duplicate });
});
