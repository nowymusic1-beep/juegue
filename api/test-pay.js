// Pasarela SIMULADA (solo fuera de producción). Permite probar pago aprobado, rechazado y pendiente sin cobrar.
import crypto from 'node:crypto';
import { handler, html, body, query, httpError, safeEqual, baseUrl } from './_lib/http.js';
import { db } from './_lib/db.js';
import * as test from './_lib/payments/test.js';
import { processNotification } from './_lib/store.js';
import { clp } from './_lib/pricing.js';

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export default handler(['GET', 'POST'], async (req, res) => {
  if (process.env.VERCEL_ENV === 'production' || process.env.PAYMENT_PROVIDER !== 'test' || !test.configured()) throw httpError(404, 'No disponible.');
  const q = { ...query(req), ...(req.method === 'POST' ? await body(req) : {}) };
  if (!safeEqual(q.s || '', test.sign(q.o || ''))) throw httpError(403, 'Enlace de pago inválido.');
  const d = await db();
  const [o] = await d.query('select id,code,token,total,status from orders where id=$1', [q.o]);
  if (!o) throw httpError(404, 'Pedido no encontrado.');
  if (req.method === 'POST') {
    const status = { aprobar: 'approved', rechazar: 'rejected', pendiente: 'pending' }[q.resultado];
    if (!status) throw httpError(400, 'Resultado inválido.');
    const id = 'TEST-' + crypto.randomUUID();
    await d.query('insert into test_payments(id,order_id,amount,currency,status) values($1,$2,$3,$4,$5)', [id, o.id, o.total, 'CLP', status]);
    // La "pasarela" avisa al servidor (mismo camino que el webhook, ya autenticado).
    await processNotification(d, 'test', { eventKey: id + ':0', paymentId: id });
    res.statusCode = 303;
    res.setHeader('Location', `${baseUrl(req)}/?pedido=${o.code}&t=${o.token}`);
    return res.end();
  }
  html(res, 200, `<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Pago de prueba · ¡Juege!</title>
<style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#070b18;color:#eaf3ff;font:16px system-ui}main{width:min(420px,92vw);background:#101a33;border:1px solid #2fe6ff66;border-radius:14px;padding:22px;box-shadow:0 0 30px #2fe6ff33}
h1{font-size:1.2rem;margin:0 0 4px}p{color:#a8bad6;font-size:.9rem}.amt{font-size:2rem;font-weight:900;margin:10px 0}button{display:block;width:100%;margin:8px 0;padding:12px;border:0;border-radius:8px;font-weight:800;font-size:1rem}
.ok{background:#2ee59d;color:#062}.no{background:#ff4d6d;color:#fff}.wait{background:#ffd34d;color:#3a2a00}.tag{display:inline-block;background:#ffd34d;color:#3a2a00;font-weight:900;font-size:.7rem;padding:3px 7px;border-radius:4px}</style>
<main><span class="tag">SIMULADOR · NO SE COBRA</span><h1>Pago del pedido ${esc(o.code)}</h1><div class="amt">${clp(o.total)} CLP</div>
<p>Elige qué resultado devuelve la pasarela de prueba.</p>
<form method="post"><input type="hidden" name="o" value="${esc(o.id)}"><input type="hidden" name="s" value="${esc(q.s)}">
<button class="ok" name="resultado" value="aprobar">Aprobar pago</button><button class="no" name="resultado" value="rechazar">Rechazar pago</button><button class="wait" name="resultado" value="pendiente">Dejar pendiente</button></form></main></html>`);
});
