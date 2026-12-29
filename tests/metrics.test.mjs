// Medición de clics y visitas: /api/track guarda eventos anónimos y el panel los resume.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from '../scripts/dev-server.mjs';
import { normalizeEvent, allowedOrigin } from '../api/_lib/metrics.js';

let server, base, cookie = '';
before(async () => {
  server = await start({ port: 0, env: { INSECURE_COOKIES: '1' } });
  base = 'http://localhost:' + server.address().port;
  const r = await fetch(base + '/api/admin?action=login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'clave-de-prueba-123' }) });
  cookie = r.headers.get('set-cookie').split(';')[0];
});
after(() => server.close());

const ev = (tipo, o = {}) => ({ tipo, session_id: o.s || 's1', visitor_id: o.v || 'v1', pagina: '/', plataforma: 'directo', dispositivo: 'movil', ...o });
const post = (events, headers = {}) => fetch(base + '/api/track', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ events }) });
const report = async days => (await (await fetch(base + '/api/admin?action=metrics&days=' + days, { headers: { cookie } })).json());

test('normaliza y descarta eventos inválidos', () => {
  assert.equal(normalizeEvent({ tipo: 'borrar_todo', session_id: 'a' }), null);
  assert.equal(normalizeEvent({ tipo: 'click' }), null, 'sin sesión');
  const e = normalizeEvent({ tipo: 'click', session_id: 'a', pagina: '/?pedido=ABC&t=secreto#ninos', plataforma: 'raro', elemento: 'x'.repeat(500), detalle: { big: 'y'.repeat(2000) } });
  assert.equal(e.pagina, '/#ninos', 'no guarda parámetros como el token del pedido');
  assert.equal(e.plataforma, 'otro');
  assert.equal(e.elemento.length, 100);
  assert.equal(e.detalle, null);
  assert.ok(allowedOrigin('https://juege.vercel.app'));
  assert.ok(allowedOrigin('https://juegue-demo-git-medicion-clics-fader1.vercel.app'));
  assert.ok(!allowedOrigin('https://otro-sitio.com'));
});

test('el panel de clics exige clave', async () => {
  assert.equal((await fetch(base + '/api/admin?action=metrics')).status, 401);
});

test('guarda eventos y arma el embudo', async () => {
  assert.equal((await post([ev('pagina'), ev('click', { elemento: 'Ver catálogo', detalle: { zona: 'catalogo' } }), ev('ver_producto', { producto: 'colo-colo-62', detalle: { titulo: 'Colo-Colo negra' } }),
    ev('agregar_carrito', { producto: 'colo-colo-62', valor: 2 }), ev('paso_checkout', { elemento: 'despacho' }), ev('iniciar_pago', { valor: 39980 }), ev('compra', { valor: 39980 }),
    ev('pagina', { s: 's2', v: 'v2', plataforma: 'instagram', campana: 'verano' }), ev('click_whatsapp', { s: 's2', v: 'v2', elemento: 'Escribir por WhatsApp' })])).status, 204);
  assert.equal((await post([ev('pagina')], { origin: 'https://otro-sitio.com' })).status, 403);
  assert.equal((await post([{ tipo: 'nada' }])).status, 400);
  const d = await report(7);
  assert.equal(d.totals.visitantes, 2);
  assert.equal(d.totals.compras, 1);
  assert.equal(d.totals.vendido, 39980);
  assert.deepEqual(d.funnel.map(f => f.sesiones), [2, 1, 1, 1, 1, 1]);
  assert.ok(d.clicks.some(c => c.elemento === 'Ver catálogo' && c.zona === 'catalogo'));
  assert.ok(d.clicks.some(c => c.tipo === 'click_whatsapp'));
  assert.deepEqual(d.products[0], { producto: 'colo-colo-62', vistas: 1, agregadas: 2, titulo: 'Colo-Colo negra' });
  assert.equal(d.sources.find(s => s.plataforma === 'instagram').sesiones, 1);
  assert.equal(d.campaigns[0].campana, 'verano');
});

test('la tienda carga el medidor', async () => {
  const html = await (await fetch(base + '/')).text();
  assert.match(html, /<script src="\/track.js"><\/script>/);
  assert.equal((await fetch(base + '/track.js')).status, 200);
});
