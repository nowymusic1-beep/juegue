// Acceso a Postgres. En producción usa DATABASE_URL; en pruebas se inyecta PGlite con setDb().
import postgres from 'postgres';
import { SCHEMA } from './schema.js';
import seed from './seed-catalog.js';

let impl = null;
let ready = null;

function fromPostgres(url) {
  const sql = postgres(url, { max: 3, idle_timeout: 20, prepare: false, ssl: url.includes('localhost') ? false : 'require' });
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
    impl = fromPostgres(process.env.DATABASE_URL);
  }
  if (!ready) ready = migrate(impl).catch(e => { ready = null; throw e; });
  await ready;
  return impl;
}

async function migrate(d) {
  await d.exec(SCHEMA);
  const [{ n }] = await d.query('select count(*)::int as n from models');
  if (n > 0) return;
  // Siembra: equipos y modelos fotografiados, SIN precio publicado ni stock. El dueño confirma ambos en el panel.
  await d.tx(async t => {
    let i = 0;
    for (const team of seed.teams) await t.query('insert into teams(id,club,grp,sort) values($1,$2,$3,$4) on conflict do nothing', [team.id, team.club, team.group, i++]);
    i = 0;
    for (const m of seed.models) {
      await t.query('insert into models(id,team_id,title,image,version,sort) values($1,$2,$3,$4,$5,$6) on conflict do nothing', [m.id, m.team, m.title, m.image, m.version, i++]);
      for (const s of ['S', 'M', 'L', 'XL', 'XXL']) await t.query('insert into variants(model_id,size,stock) values($1,$2,0) on conflict do nothing', [m.id, s]);
    }
  });
}
