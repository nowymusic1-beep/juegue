// Medición de la tienda: validación de eventos y reportes del panel.
import crypto from 'node:crypto';
import { clientIp } from './http.js';

export const MAX_EVENTS = 20;
export const TIPOS = new Set(['pagina', 'click', 'click_whatsapp', 'click_salida', 'scroll', 'pantalla', 'ver_producto', 'elegir_equipo',
  'buscar', 'agregar_carrito', 'paso_checkout', 'iniciar_pago', 'pedido_whatsapp', 'compra']);
const PLATAFORMAS = new Set(['meta', 'instagram', 'tiktok', 'google', 'whatsapp', 'youtube', 'email', 'directo', 'otro']);
const DISPOSITIVOS = new Set(['movil', 'tablet', 'escritorio']);

const txt = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const num = v => (v !== null && v !== '' && v !== undefined && Number.isFinite(Number(v)) && Math.abs(Number(v)) < 1e9 ? Number(v) : null);
function json(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const s = JSON.stringify(v);
  return s.length <= 1000 ? JSON.parse(s) : null;
}
// Solo la ruta: sin parámetros, para no guardar códigos de pedido ni tokens que vienen en la dirección.
function page(v) {
  const raw = txt(v, 300);
  if (!raw) return null;
  try { const u = new URL(raw, 'https://x.cl'); return (u.pathname + (/^#[a-z0-9-]{1,30}$/i.test(u.hash) ? u.hash : '')).slice(0, 120); } catch { return null; }
}

export function normalizeEvent(e) {
  if (!e || typeof e !== 'object' || !TIPOS.has(e.tipo)) return null;
  const session_id = txt(e.session_id, 64);
  if (!session_id) return null;
  return {
    session_id, visitor_id: txt(e.visitor_id, 64), tipo: e.tipo, pagina: page(e.pagina),
    producto: txt(e.producto, 60), elemento: txt(e.elemento, 100), valor: num(e.valor), detalle: json(e.detalle),
    origen: txt(e.origen, 80), medio: txt(e.medio, 80),
    plataforma: PLATAFORMAS.has(e.plataforma) ? e.plataforma : e.plataforma ? 'otro' : null,
    campana: txt(e.campana, 120), contenido: txt(e.contenido, 120), termino: txt(e.termino, 120), referrer: txt(e.referrer, 200),
    dispositivo: DISPOSITIVOS.has(e.dispositivo) ? e.dispositivo : null,
  };
}

// La sal cambia cada día: sirve para contar visitas sin poder seguir a una persona entre días. No se guarda la IP.
export function ipHash(req) {
  const ip = clientIp(req);
  if (!ip) return null;
  const salt = process.env.TRACK_SALT || process.env.ADMIN_SESSION_SECRET || 'juege';
  return crypto.createHash('sha256').update(salt + ':' + new Date().toISOString().slice(0, 10) + ':' + ip).digest('hex').slice(0, 32);
}

export function allowedOrigin(origin) {
  if (!origin) return true; // sendBeacon del mismo sitio puede llegar sin Origin
  let host;
  try { host = new URL(origin).hostname; } catch { return false; }
  let site = '';
  try { site = process.env.SITE_URL ? new URL(process.env.SITE_URL).hostname : ''; } catch {}
  return host === site || host === 'juege.vercel.app' || /^juegue-demo[a-z0-9-]*\.vercel\.app$/.test(host) || host === 'localhost' || host === '127.0.0.1';
}

const FUNNEL = [['Entraron a la tienda', "tipo='pagina'"], ['Abrieron una camiseta', "tipo='ver_producto'"], ['Agregaron al carrito', "tipo='agregar_carrito'"],
  ['Llegaron al despacho', "tipo='paso_checkout' and elemento='despacho'"], ['Fueron a pagar o pidieron por WhatsApp', "tipo in ('iniciar_pago','pedido_whatsapp')"], ['Compraron', "tipo='compra'"]];

export async function metricsReport(d, q) {
  const days = [1, 7, 30, 90].includes(Number(q.days)) ? Number(q.days) : 7;
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const W = 'created_at >= $1';
  const one = async (sql) => (await d.query(sql, [since]))[0];
  const many = sql => d.query(sql, [since]);
  const totals = await one(`select count(distinct visitor_id)::int as visitantes, count(distinct session_id)::int as sesiones,
    count(*) filter (where tipo='pagina')::int as visitas, count(*) filter (where tipo like 'click%')::int as clics,
    count(*) filter (where tipo='compra')::int as compras, coalesce(sum(valor) filter (where tipo='compra'),0)::int as vendido
    from eventos where ${W}`);
  const funnel = [];
  for (const [label, cond] of FUNNEL) funnel.push({ label, sesiones: (await one(`select count(distinct session_id)::int as n from eventos where ${W} and ${cond}`)).n });
  return {
    days, totals, funnel,
    clicks: await many(`select elemento, tipo, coalesce(detalle->>'zona','') as zona, count(*)::int as n, count(distinct session_id)::int as sesiones
      from eventos where ${W} and tipo like 'click%' and elemento is not null group by 1,2,3 order by n desc limit 25`),
    screens: await many(`select elemento, count(*)::int as n, count(distinct session_id)::int as sesiones from eventos where ${W} and tipo='pantalla' group by 1 order by n desc limit 15`),
    products: await many(`select producto, count(*) filter (where tipo='ver_producto')::int as vistas,
      coalesce(sum(coalesce(valor,1)) filter (where tipo='agregar_carrito'),0)::int as agregadas,
      max(detalle->>'titulo') as titulo
      from eventos where ${W} and tipo in ('ver_producto','agregar_carrito') and producto is not null group by 1 order by vistas desc, agregadas desc limit 20`),
    teams: await many(`select producto as equipo, count(*)::int as n from eventos where ${W} and tipo in ('elegir_equipo','buscar') and producto is not null group by 1 order by n desc limit 15`),
    sources: await many(`select coalesce(plataforma,'directo') as plataforma, count(distinct session_id)::int as sesiones,
      count(distinct session_id) filter (where tipo in ('compra','pedido_whatsapp'))::int as con_pedido
      from eventos where ${W} group by 1 order by sesiones desc`),
    campaigns: await many(`select campana, coalesce(plataforma,'') as plataforma, count(distinct session_id)::int as sesiones from eventos where ${W} and campana is not null group by 1,2 order by sesiones desc limit 10`),
    devices: await many(`select coalesce(dispositivo,'?') as dispositivo, count(distinct session_id)::int as sesiones from eventos where ${W} group by 1 order by sesiones desc`),
    scroll: await many(`select valor::int as hasta, count(distinct session_id)::int as sesiones from eventos where ${W} and tipo='scroll' group by 1 order by 1`),
    byDay: await many(`select to_char(created_at at time zone 'America/Santiago','YYYY-MM-DD') as dia, count(distinct visitor_id)::int as visitantes,
      count(*) filter (where tipo like 'click%')::int as clics from eventos where ${W} group by 1 order by 1`),
  };
}
