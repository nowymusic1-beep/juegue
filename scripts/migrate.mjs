// Crea las tablas y siembra los modelos fotografiados (sin precio ni stock). Uso: DATABASE_URL=... node scripts/migrate.mjs
import { db } from '../api/_lib/db.js';
const d = await db();
const [{ n }] = await d.query('select count(*)::int as n from models');
console.log('Base lista. Modelos sembrados:', n, '(sin precio publicado ni stock: se cargan en el panel).');
process.exit(0);
