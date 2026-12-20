import { handler, send } from './_lib/http.js';
import { db } from './_lib/db.js';
import { publicCatalog, zones } from './_lib/store.js';
import { FREE_SHIPPING_OVER } from './_lib/pricing.js';
import { activeProvider } from './_lib/payments/index.js';
import { getStore } from './_lib/admin.js';
import { COMMUNES } from './_lib/communes.js';

export default handler(['GET'], async (req, res) => {
  const d = await db();
  const store = await getStore(d);
  const prov = activeProvider();
  send(res, 200, {
    models: await publicCatalog(d),
    zones: (await zones(d)).map(z => ({ region: z.region, enabled: z.enabled, fee: z.enabled ? z.fee : null, eta: z.eta, carrier: z.carrier, communes: z.enabled ? COMMUNES[z.region] : [] })),
    freeShippingOver: FREE_SHIPPING_OVER,
    payments: prov ? { provider: prov.name, label: prov.label, test: prov.name === 'test' || process.env.VERCEL_ENV !== 'production' } : null,
    whatsapp: process.env.WHATSAPP_NUMBER || '56948427395',
    store: { name: store.legal_name, rut: store.rut, email: store.email, despacho: store.despacho, cambios: store.cambios, privacidad: store.privacidad },
  });
});
