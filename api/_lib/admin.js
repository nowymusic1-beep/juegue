import { httpError } from './http.js';
import { SIZES, zones, releaseExpired } from './store.js';
import { REGIONS } from './pricing.js';
import { paymentsReason, activeProvider } from './payments/index.js';
import { mailConfigured, flushOutbox } from './mail.js';
import { metricsReport } from './metrics.js';

const int = (v, { min = 0, max = 10_000_000, nullable = false } = {}) => {
  if (nullable && (v === null || v === '' || v === undefined)) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw httpError(400, 'Número inválido: ' + v);
  return n;
};
// Un cupón con fecha vale hasta el final de ese día en Chile.
const day = v => {
  if (!v) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw httpError(400, 'Fecha de vencimiento inválida.');
  return v;
};
const text = (v, max) => String(v ?? '').trim().slice(0, max);

export const STATUS = { pending_payment: 'Esperando pago', paid: 'Pagado', rejected: 'Pago rechazado', expired: 'Vencido sin pago', cancelled: 'Cancelado', refunded: 'Reembolsado' };
export const FULFILLMENT = ['por_preparar', 'preparado', 'despachado', 'entregado'];

export async function getStore(d) {
  const [row] = await d.query("select value from settings where key='store'");
  return { legal_name: '', rut: '', email: '', address: '', despacho: '', cambios: '', privacidad: '', photo_rights: false, brand_rights: false, ...(row?.value ?? {}) };
}

export async function launchChecklist(d) {
  const [{ n: live }] = await d.query('select count(distinct m.id)::int as n from models m join variants v on v.model_id=m.id where m.active and m.price is not null and v.stock>0');
  const [{ n: ships }] = await d.query('select count(*)::int as n from shipping_zones where enabled');
  const s = await getStore(d);
  const pay = paymentsReason();
  return [
    ['Productos publicados con stock', live > 0, live + ' modelos visibles en la tienda'],
    ['Proveedor de pago', !pay, pay || activeProvider().label],
    ['Cobros reales', process.env.STORE_LIVE === 'true' && process.env.PAYMENT_PROVIDER !== 'test', process.env.STORE_LIVE === 'true' ? 'Activados' : 'Desactivados (modo prueba)'],
    ['Despacho por región', ships > 0, ships + ' regiones habilitadas'],
    ['Correo de confirmación', mailConfigured(), mailConfigured() ? 'Envío automático activo' : 'Sin proveedor de correo: la confirmación queda en cola y se ve en la página del pedido'],
    ['Datos de la tienda', Boolean(s.legal_name && s.rut && s.email), s.legal_name ? s.legal_name + ' · ' + s.rut : 'Falta razón social, RUT y correo'],
    ['Políticas de despacho, cambios y privacidad', Boolean(s.despacho && s.cambios && s.privacidad), 'Se muestran al pie de la tienda'],
    ['Derechos de fotos y marcas confirmados', Boolean(s.photo_rights && s.brand_rights), 'Confirmación del dueño'],
    ['Políticas revisadas por el dueño', Boolean(s.policies_reviewed), s.policies_reviewed ? 'Revisadas' : 'Son un borrador: revísalas y marca la casilla en Tienda y políticas'],
  ].map(([label, ok, detail]) => ({ label, ok, detail }));
}

export async function run(d, action, input, q) {
  switch (action) {
    case 'summary': {
      await releaseExpired(d);
      const counts = await d.query('select status, count(*)::int as n, coalesce(sum(total),0)::int as total from orders group by status');
      const review = await d.query("select count(*)::int as n from orders where review is not null and review<>'resuelto'");
      const noAddress = await d.query("select count(*)::int as n from orders where status='paid' and fulfillment in ('por_preparar','preparado') and (coalesce(customer->>'address','')='' or coalesce(customer->>'comuna','')='')");
      return { checklist: await launchChecklist(d), counts, review: review[0].n, noAddress: noAddress[0].n, test: process.env.PAYMENT_PROVIDER === 'test' };
    }
    case 'metrics': return metricsReport(d, q);
    case 'orders': {
      await releaseExpired(d);
      const st = q.status && STATUS[q.status] ? q.status : null;
      const rows = await d.query(`select id,code,status,payment_status,fulfillment,review,total,customer,created_at,paid_at,
        (select coalesce(sum(qty),0)::int from order_items i where i.order_id=o.id) as units from orders o
        where ($1::text is null or status=$1) order by created_at desc limit 200`, [st]);
      return { orders: rows.map(r => ({ ...r, customer: { name: r.customer.name, comuna: r.customer.comuna || '', region: r.customer.region }, needsAddress: !(r.customer.comuna && r.customer.address) })) };
    }
    case 'order': {
      const [o] = await d.query('select * from orders where id=$1', [q.id]);
      if (!o) throw httpError(404, 'Pedido no encontrado.');
      return { order: o, items: await d.query('select * from order_items where order_id=$1', [o.id]),
        log: await d.query('select at,msg from order_log where order_id=$1 order by id', [o.id]),
        outbox: await d.query('select id,kind,channel,to_addr,subject,body,status,error,sent_at from outbox where order_id=$1 order by id', [o.id]) };
    }
    case 'order.update': {
      const f = input.fulfillment;
      if (f && !FULFILLMENT.includes(f)) throw httpError(400, 'Estado de despacho inválido.');
      const [o] = await d.query('select status, customer from orders where id=$1', [input.id]);
      if (!o) throw httpError(404, 'Pedido no encontrado.');
      if (f && f !== 'por_preparar' && o.status !== 'paid') throw httpError(409, 'Solo se despachan pedidos pagados.');
      if (f && f !== 'por_preparar' && !(o.customer?.comuna && o.customer?.address)) throw httpError(409, 'Falta la dirección del cliente. Pídesela por WhatsApp antes de preparar el despacho.');
      await d.query(`update orders set fulfillment=coalesce($2,fulfillment), tracking=$3, admin_note=$4,
        review=case when $5::boolean then 'resuelto' else review end where id=$1`,
        [input.id, f || null, text(input.tracking, 120) || null, text(input.admin_note, 500) || null, Boolean(input.resolveReview)]);
      await d.query('insert into order_log(order_id,msg) values($1,$2)', [input.id, 'Administración: ' + [f && 'despacho → ' + f, input.tracking && 'seguimiento ' + text(input.tracking, 120), input.resolveReview && 'alerta marcada como resuelta'].filter(Boolean).join(', ') || 'nota actualizada']);
      return { ok: true };
    }
    case 'outbox.sent': {
      await d.query("update outbox set status='enviado', sent_at=now(), error='marcado a mano' where id=$1", [int(input.id, { min: 1 })]);
      return { ok: true };
    }
    case 'outbox.retry': { await flushOutbox(d); return { ok: true, configured: mailConfigured() }; }
    case 'products': {
      const rows = await d.query(`select m.id,m.title,m.image,m.assets,m.version,m.price,m.active,t.club,t.grp,
        json_agg(json_build_object('size',v.size,'stock',v.stock) order by array_position(array['S','M','L','XL','XXL','8','10','12','14','16'],v.size)) as sizes
        from models m join teams t on t.id=m.team_id join variants v on v.model_id=m.id group by m.id,t.club,t.grp,t.sort order by t.sort,m.sort`);
      const reserved = await d.query(`select i.model_id,i.size,sum(i.qty)::int as qty from order_items i join orders o on o.id=i.order_id
        where o.status='pending_payment' and o.stock_held group by 1,2`);
      return { products: rows, reserved };
    }
    case 'product.update': {
      const price = int(input.price, { min: 1000, max: 1_000_000, nullable: true });
      const active = Boolean(input.active);
      if (active && price == null) throw httpError(400, 'Para publicar un modelo debes ponerle precio.');
      const title = text(input.title, 90);
      const r = await d.tx(async t => {
        const upd = await t.query('update models set price=$2, active=$3, title=coalesce(nullif($4,\'\'),title), updated_at=now() where id=$1 returning id', [input.id, price, active, title]);
        if (!upd.length) throw httpError(404, 'Modelo no encontrado.');
        for (const s of SIZES) if (input.stock?.[s] !== undefined) {
          const stock = int(input.stock[s], { max: 9999 });
          // stockBase = lo que mostraba el panel al editar. Una talla sin cambios no se toca, y si se vendió
          // entremedio se avisa en vez de reponer la unidad vendida.
          const base = input.stockBase?.[s] === undefined ? null : int(input.stockBase[s], { max: 9999 });
          if (base === stock) continue;
          const done = await t.query('update variants set stock=$3 where model_id=$1 and size=$2 and ($4::int is null or stock=$4) returning stock', [input.id, s, stock, base]);
          if (done.length || base === null) continue;
          const [now] = await t.query('select stock from variants where model_id=$1 and size=$2', [input.id, s]);
          if (now) throw Object.assign(httpError(409, `El stock de la talla ${s} cambió a ${now.stock} mientras editabas. No se guardó nada: revisa y guarda de nuevo.`), { extra: { size: s, stock: now.stock } });
        }
        return upd;
      });
      return { ok: r.length === 1 };
    }
    case 'shipping': return { zones: await zones(d) };
    case 'shipping.update': {
      if (!Array.isArray(input.zones)) throw httpError(400, 'Datos inválidos.');
      await d.tx(async t => {
        for (const z of input.zones) {
          if (!REGIONS.includes(z.region)) throw httpError(400, 'Región inválida.');
          await t.query(`insert into shipping_zones(region,fee,fee_multi,carrier,enabled,eta) values($1,$2,$3,$4,$5,$6)
            on conflict (region) do update set fee=excluded.fee, fee_multi=excluded.fee_multi, carrier=excluded.carrier, enabled=excluded.enabled, eta=excluded.eta`,
          [z.region, int(z.fee, { max: 200000 }), int(z.fee_multi ?? z.fee, { max: 200000 }), text(z.carrier, 40), Boolean(z.enabled), text(z.eta, 60)]);
        }
      });
      return { ok: true };
    }
    case 'coupons': return { coupons: await d.query('select * from coupons order by code') };
    case 'coupon.save': {
      const code = text(input.code, 24).toUpperCase();
      if (!/^[A-Z0-9_-]{3,24}$/.test(code)) throw httpError(400, 'Código inválido (3 a 24 letras, números, - o _).');
      const kind = input.kind === 'amount' ? 'amount' : 'pct';
      const value = int(input.value, { min: 1, max: kind === 'pct' ? 90 : 500000 });
      await d.query(`insert into coupons(code,kind,value,active,min_subtotal,max_uses,expires_at)
        values($1,$2,$3,$4,$5,$6,(($7::text::date + 1)::timestamp at time zone 'America/Santiago') - interval '1 second')
        on conflict(code) do update set kind=excluded.kind,value=excluded.value,active=excluded.active,min_subtotal=excluded.min_subtotal,max_uses=excluded.max_uses,expires_at=excluded.expires_at`,
      [code, kind, value, input.active !== false, int(input.min_subtotal ?? 0), int(input.max_uses, { min: 1, nullable: true }), day(input.expires_at)]);
      return { ok: true };
    }
    case 'store': return { store: await getStore(d) };
    case 'store.save': {
      const s = { legal_name: text(input.legal_name, 120), rut: text(input.rut, 14), email: text(input.email, 120), address: text(input.address, 160),
        despacho: text(input.despacho, 4000), cambios: text(input.cambios, 4000), privacidad: text(input.privacidad, 6000),
        photo_rights: Boolean(input.photo_rights), brand_rights: Boolean(input.brand_rights), policies_reviewed: Boolean(input.policies_reviewed) };
      await d.query("insert into settings(key,value) values('store',$1::text::jsonb) on conflict(key) do update set value=excluded.value", [JSON.stringify(s)]);
      return { ok: true };
    }
    default: throw httpError(404, 'Acción desconocida.');
  }
}
