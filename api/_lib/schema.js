export const SCHEMA = `
create table if not exists teams(id text primary key, club text not null, grp text not null, sort int not null default 0);
create table if not exists models(
  id text primary key, team_id text not null references teams(id), title text not null, image text not null,
  version text not null default 'regular', price int check (price is null or price > 0),
  active boolean not null default false, sort int not null default 0, updated_at timestamptz not null default now(),
  assets jsonb, source text);
create table if not exists variants(model_id text not null references models(id), size text not null,
  stock int not null default 0 check (stock >= 0), primary key(model_id,size));
create table if not exists settings(key text primary key, value jsonb not null);
create table if not exists shipping_zones(region text primary key, fee int not null default 0 check (fee >= 0),
  fee_multi int not null default 0 check (fee_multi >= 0), carrier text not null default '',
  enabled boolean not null default false, eta text not null default '');
create table if not exists coupons(code text primary key, kind text not null check (kind in ('pct','amount')),
  value int not null check (value > 0), active boolean not null default true, min_subtotal int not null default 0,
  max_uses int, uses int not null default 0, expires_at timestamptz);
create table if not exists orders(
  id text primary key, code text not null unique, token text not null, status text not null,
  customer jsonb not null, region text not null, subtotal int not null, discount int not null, shipping int not null,
  total int not null, coupon_code text, provider text not null, provider_ref text, payment_status text,
  review text, fulfillment text not null default 'por_preparar', tracking text, admin_note text,
  stock_held boolean not null default true, idem_key text unique, ip text,
  created_at timestamptz not null default now(), expires_at timestamptz not null, paid_at timestamptz);
create table if not exists order_items(order_id text not null references orders(id), model_id text not null, size text not null,
  qty int not null check (qty > 0), unit_price int not null, title text not null);
create table if not exists payment_events(provider text not null, event_key text not null, received_at timestamptz not null default now(),
  payment_id text, result text, primary key(provider,event_key));
create table if not exists order_log(id serial primary key, order_id text not null, at timestamptz not null default now(), msg text not null);
create table if not exists outbox(id serial primary key, order_id text not null, kind text not null, channel text not null,
  to_addr text, subject text, body text not null, status text not null default 'pendiente', error text,
  created_at timestamptz not null default now(), sent_at timestamptz, unique(order_id,kind,channel));
create table if not exists test_payments(id text primary key, order_id text not null, amount int not null, currency text not null,
  status text not null, created_at timestamptz not null default now());
create table if not exists login_attempts(ip text not null, at timestamptz not null default now());
create index if not exists orders_created on orders(created_at desc);
create table if not exists eventos(id bigserial primary key, created_at timestamptz not null default now(),
  session_id text not null, visitor_id text, tipo text not null, pagina text, producto text, elemento text, valor numeric,
  detalle jsonb, origen text, medio text, plataforma text, campana text, contenido text, termino text, referrer text,
  dispositivo text, user_agent text, ip_hash text, pais text, region text, ciudad text);
create index if not exists eventos_created on eventos(created_at desc);
create index if not exists eventos_tipo on eventos(tipo, created_at desc);
`;
