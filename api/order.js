import { handler, send, query, body } from './_lib/http.js';
import { db } from './_lib/db.js';
import { orderForCustomer, setOrderAddress } from './_lib/store.js';

export default handler(['GET', 'POST'], async (req, res) => {
  if (req.method === 'POST') { const b = await body(req); return send(res, 200, await setOrderAddress(await db(), b.code, b.t, b)); }
  const q = query(req); send(res, 200, await orderForCustomer(await db(), q.code, q.t));
});
