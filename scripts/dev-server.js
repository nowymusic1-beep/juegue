'use strict';

// Servidor local para desarrollo y pruebas: sirve los archivos estáticos y
// ejecuta las funciones de /api igual que Vercel (req.query, req.body JSON).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };

function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/__reset' && process.env.DEV_RESET === '1' && req.method === 'POST') {
      require(path.join(ROOT, 'server/lib/store')).store._reset();
      res.setHeader('Content-Type', 'application/json');
      return res.end('{"ok":true}');
    }
    if (url.pathname.startsWith('/api/')) {
      const rel = url.pathname.replace(/\/$/, '');
      const file = path.join(ROOT, rel + '.js');
      if (!file.startsWith(path.join(ROOT, 'api') + path.sep) || !fs.existsSync(file)) {
        res.statusCode = 404; res.setHeader('Content-Type', 'application/json'); return res.end('{"error":"NOT_FOUND"}');
      }
      delete require.cache[require.resolve(file)];
      const handler = require(file);
      req.query = Object.fromEntries(url.searchParams);
      try {
        await handler(req, res);
      } catch (e) {
        console.error('API error', rel, e);
        if (!res.headersSent) { res.statusCode = 500; res.setHeader('Content-Type', 'application/json'); }
        res.end('{"error":"INTERNAL"}');
      }
      return;
    }
    let p = decodeURIComponent(url.pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, p);
    const hidden = ['api', 'server', 'scripts', 'test', '.git'].some((d) => file.startsWith(path.join(ROOT, d) + path.sep) || file.includes(`${path.sep}.git${path.sep}`));
    if (!file.startsWith(ROOT + path.sep) || hidden || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.statusCode = 404; return res.end('Not found');
    }
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT || 4173);
  process.env.PAYMENT_PROVIDER = process.env.PAYMENT_PROVIDER ?? 'sandbox';
  process.env.ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? 'dev-admin-token-000000000000000000';
  process.env.SHIPPING_FEE_CLP = process.env.SHIPPING_FEE_CLP ?? '4990';
  process.env.DEV_RESET = process.env.DEV_RESET ?? '1';
  createServer().listen(port, () => console.log(`Juege en http://localhost:${port}`));
}

module.exports = { createServer };
