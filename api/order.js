import { handler, send, query, body } from './_lib/http.js';
import { db } from './_lib/db.js';
import { orderForCustomer, saveAddress } from './_lib/store.js';

export default handler(['GET', 'POST'], async (req, res) => {
  const q = query(req);
  if (req.method === 'POST') { const b = await body(req); send(res, 200, await saveAddress(await db(), q.code ?? b.code, q.t ?? b.t, b)); return; }
  send(res, 200, await orderForCustomer(await db(), q.code, q.t));
});
