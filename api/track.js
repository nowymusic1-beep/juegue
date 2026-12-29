// Medición propia y anónima de la tienda (visitas, clics, pantallas, embudo). Ver /track.js y el panel → Clics.
import { handler, send, body, httpError } from './_lib/http.js';
import { db } from './_lib/db.js';
import { normalizeEvent, ipHash, allowedOrigin, MAX_EVENTS } from './_lib/metrics.js';

export default handler(['POST'], async (req, res) => {
  if (!allowedOrigin(req.headers.origin)) throw httpError(403, 'Origen no autorizado.');
  const input = await body(req);
  const rows = (Array.isArray(input?.events) ? input.events.slice(0, MAX_EVENTS) : []).map(normalizeEvent).filter(Boolean);
  if (!rows.length) throw httpError(400, 'Sin eventos válidos.');
  const h = n => { const v = req.headers[n]; if (!v) return null; try { return decodeURIComponent(v); } catch { return String(v); } };
  const extra = { user_agent: String(req.headers['user-agent'] || '').slice(0, 300) || null, ip_hash: ipHash(req),
    pais: h('x-vercel-ip-country')?.slice(0, 2) ?? null, region: h('x-vercel-ip-country-region')?.slice(0, 40) ?? null, ciudad: h('x-vercel-ip-city')?.slice(0, 80) ?? null };
  try {
    const d = await db();
    const cols = ['session_id', 'visitor_id', 'tipo', 'pagina', 'producto', 'elemento', 'valor', 'detalle', 'origen', 'medio', 'plataforma',
      'campana', 'contenido', 'termino', 'referrer', 'dispositivo', 'user_agent', 'ip_hash', 'pais', 'region', 'ciudad'];
    const params = [], values = rows.map(r => {
      const row = { ...r, ...extra, detalle: r.detalle ? JSON.stringify(r.detalle) : null };
      return '(' + cols.map(c => { params.push(row[c] ?? null); return '$' + params.length + (c === 'detalle' ? '::text::jsonb' : ''); }).join(',') + ')';
    });
    await d.query(`insert into eventos(${cols.join(',')}) values ${values.join(',')}`, params);
  } catch (e) {
    console.error('Track insert failed', e.message); // la medición nunca debe romper la tienda
  }
  res.statusCode = 204; res.setHeader('Cache-Control', 'no-store'); res.end();
});
