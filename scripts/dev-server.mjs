// Servidor local que imita Vercel: archivos estáticos + funciones de /api. Base de datos: PGlite en memoria
// (datos de prueba, separados del catálogo real) o DATABASE_URL si existe.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.webp': 'image/webp', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml', '.css': 'text/css; charset=utf-8' };

export async function start({ port = 3000, env = {} } = {}) {
  Object.assign(process.env, { NODE_ENV: 'test', PAYMENT_PROVIDER: 'test', TEST_PAYMENT_SECRET: 'local-test-secret-123456',
    ADMIN_PASSWORD: 'clave-de-prueba-123', ADMIN_SESSION_SECRET: 'x'.repeat(40), ...env });
  const { setDb, fromPglite } = await import(pathToFileURL(path.join(root, 'api/_lib/db.js')));
  if (!process.env.DATABASE_URL) {
    const { PGlite } = await import('@electric-sql/pglite');
    setDb(fromPglite(new PGlite()));
  }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      const file = path.join(root, url.pathname.replace(/\/$/, '') + '.js');
      if (!file.startsWith(path.join(root, 'api')) || url.pathname.includes('/_lib') || !fs.existsSync(file)) { res.statusCode = 404; return res.end('{}'); }
      req.query = Object.fromEntries(url.searchParams);
      const mod = await import(pathToFileURL(file));
      return mod.default(req, res);
    }
    let file = path.join(root, decodeURIComponent(url.pathname));
    if (!file.startsWith(root) || file.includes('node_modules') || file.includes('/.git')) { res.statusCode = 404; return res.end(); }
    if (url.pathname === '/') file = path.join(root, 'index.html');
    fs.readFile(file, (err, data) => {
      if (err) { res.statusCode = 404; return res.end('not found'); }
      res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
      res.end(data);
    });
  });
  await new Promise(r => server.listen(port, r));
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  await start({ port });
  console.log('¡Juege! local en http://localhost:' + port + ' (pagos simulados, base de datos de prueba en memoria)');
}
