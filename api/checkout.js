import { handler, send, body, baseUrl, clientIp } from './_lib/http.js';
import { db } from './_lib/db.js';
import { checkout } from './_lib/store.js';

export default handler(['POST'], async (req, res) => send(res, 200, await checkout(await db(), await body(req), { base: baseUrl(req), ip: clientIp(req) })));
