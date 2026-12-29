// Crea las tablas y siembra el catálogo inicial (publicado, con precio y stock). Uso: DATABASE_URL=... node scripts/migrate.mjs
import { db } from '../api/_lib/db.js';
const d = await db();
const [{ n }] = await d.query('select count(*)::int as n from models');
console.log('Base lista. Modelos sembrados:', n, '(precio y stock se administran en el panel).');
process.exit(0);
