import { handler, send, body } from './_lib/http.js';
import { db } from './_lib/db.js';
import { quote } from './_lib/store.js';

export default handler(['POST'], async (req, res) => send(res, 200, await quote(await db(), await body(req))));
