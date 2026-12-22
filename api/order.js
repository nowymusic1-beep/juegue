import { handler, send, query } from './_lib/http.js';
import { db } from './_lib/db.js';
import { orderForCustomer } from './_lib/store.js';

export default handler(['GET'], async (req, res) => { const q = query(req); send(res, 200, await orderForCustomer(await db(), q.code, q.t)); });
