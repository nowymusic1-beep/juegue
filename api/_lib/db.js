// Acceso a Postgres. En producción usa DATABASE_URL; en pruebas se inyecta PGlite con setDb().
import postgres from 'postgres';
import { SCHEMA } from './schema.js';
import seed from './seed-catalog.js';
import kids from './seed-kids.js';
import { SEED_ZONES, SEED_STORE } from './seed-store.js';

let impl = null;
let ready = null;

// DB_SCHEMA separa datos (p. ej. 'preview' para la vista previa) dentro de la misma base. Usa la conexión
// directa, porque el pooler no respeta search_path por sesión.
function fromPostgres(url, schema) {
  const sql = postgres(url, { max: 3, idle_timeout: 20, prepare: false, ssl: url.includes('localhost') ? false : 'require',
    ...(schema ? { connection: { search_path: schema } } : {}) });
  const wrap = s => ({ query: (text, params = []) => s.unsafe(text, params) });
  return {
    ...wrap(sql),
    exec: text => sql.unsafe(text),
    tx: fn => sql.begin(t => fn(wrap(t))),
  };
}

export function fromPglite(pg) {
  const wrap = c => ({ query: async (text, params = []) => (await c.query(text, params)).rows });
  return {
    ...wrap(pg),
    exec: text => pg.exec(text),
    tx: fn => pg.transaction(t => fn(wrap(t))),
  };
}

export function setDb(d) { impl = d; ready = null; }

export async function db() {
  if (!impl) {
    if (!process.env.DATABASE_URL) throw Object.assign(new Error('Falta DATABASE_URL'), { status: 503, public: 'La tienda no tiene base de datos configurada.' });
    const schema = process.env.DB_SCHEMA;
    if (schema && !/^[a-z_][a-z0-9_]{0,30}$/.test(schema)) throw new Error('DB_SCHEMA inválido');
    impl = fromPostgres(schema ? process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL : process.env.DATABASE_URL, schema);
    if (schema) await impl.exec(`create schema if not exists ${schema}`);
  }
  if (!ready) ready = migrate(impl).catch(e => { ready = null; throw e; });
  await ready;
  return impl;
}

async function migrate(d) {
  await d.exec(SCHEMA);
  const [{ n }] = await d.query('select count(*)::int as n from models');
  if (n > 0) { await seedKids(d); return termoPrice(d); }
  // Siembra única: catálogo de Pasión Fútbol a $19.990 con 1 unidad por talla disponible (aprobado por el dueño),
  // tarifas de despacho por zona y datos de la tienda. Después todo se administra en el panel.
  await d.tx(async t => {
    let i = 0;
    for (const team of seed.teams) await t.query('insert into teams(id,club,grp,sort) values($1,$2,$3,$4) on conflict do nothing', [team.id, team.club, team.group, i++]);
    i = 0;
    for (const m of seed.models) {
      await t.query('insert into models(id,team_id,title,image,price,active,sort,assets,source) values($1,$2,$3,$4,$5,true,$6,$7::text::jsonb,$8) on conflict do nothing',
        [m.id, m.team, m.title, m.image, m.price, i++, m.assets ? JSON.stringify(m.assets) : null, m.source]);
      for (const s of ['S', 'M', 'L', 'XL', 'XXL']) await t.query('insert into variants(model_id,size,stock) values($1,$2,$3) on conflict do nothing', [m.id, s, m.stock[s] ?? 0]);
    }
    for (const z of SEED_ZONES) await t.query('insert into shipping_zones(region,fee,fee_multi,carrier,enabled,eta) values($1,$2,$3,$4,true,$5) on conflict do nothing', [z.region, z.fee, z.fee_multi, z.carrier, z.eta]);
    await t.query("insert into settings(key,value) values('store',$1::text::jsonb) on conflict do nothing", [JSON.stringify(SEED_STORE)]);
  });
  await seedKids(d);
  await termoPrice(d);
}

// Una sola vez (pedido del dueño, 29-dic-2026): las camisetas termoselladas pasan a $25.000.
// Solo cambia las que siguen a $19.990, para no pisar un precio editado a mano en el panel.
async function termoPrice(d) {
  await d.tx(async t => {
    const first = await t.query("insert into settings(key,value) values('precio_termosellada_25000','true'::jsonb) on conflict do nothing returning key");
    if (first.length) await t.query("update models set price=25000, updated_at=now() where title ilike '%termosellad%' and price=19990");
  });
}

// Agrega los modelos de niño que falten, sin tocar los que ya existen (ni su precio o stock).
// La marca se guarda en la misma transacción que la siembra: si existe, no hay nada que hacer en este arranque.
async function seedKids(d) {
  if ((await d.query("select 1 from settings where key='ninos_colo_u_madrid'")).length) return;
  await d.tx(async t => {
    let i = 1000;
    for (const m of kids) {
      await t.query('insert into models(id,team_id,title,image,price,active,sort,assets,source) values($1,$2,$3,$4,$5,true,$6,$7::text::jsonb,$8) on conflict do nothing',
        [m.id, m.team, m.title, m.image, m.price, i++, m.assets ? JSON.stringify(m.assets) : null, m.source]);
      for (const s of ['8', '10', '12', '14', '16']) await t.query('insert into variants(model_id,size,stock) values($1,$2,$3) on conflict do nothing', [m.id, s, m.stock[s] ?? 0]);
    }
    // Una sola vez: repone los modelos de Colo-Colo, la U y Real Madrid que ya existían sin stock.
    const first = await t.query("insert into settings(key,value) values('ninos_colo_u_madrid','true'::jsonb) on conflict do nothing returning key");
    if (first.length) for (const m of kids.filter(k => ['colo-colo', 'u-de-chile', 'real-madrid'].includes(k.team)))
      await t.query('update variants set stock=1 where model_id=$1 and stock=0', [m.id]);
  });
}
