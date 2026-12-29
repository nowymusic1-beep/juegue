// ¡Juege! · Tienda real: catálogo e inventario del servidor, checkout, estado del pedido y administración.
// Se carga después del script principal y usa sus funciones (render, updateCart, cart, live, esc, CLP, qs…).
(() => {
  'use strict';
  const LS = { region: 'juege-region', coupon: 'juege-coupon', customer: 'juege-customer' };
  const ls = { get(k, f = null) { try { return JSON.parse(localStorage.getItem(k)) ?? f; } catch { return f; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  let shop = null, quoteData = null, quoteSeq = 0, quoteTimer = 0, step = 1, payKey = null, payKeyFor = '';
  let region = ls.get(LS.region, ''), coupon = ls.get(LS.coupon, '');
  const money = n => CLP.format(n);
  const track = (tipo, data) => { try { window.juegeTrack?.(tipo, data); } catch {} };
  const waLink = text => 'https://wa.me/' + (shop?.whatsapp || '56948427395') + '?text=' + encodeURIComponent(text);

  async function getJSON(url, opts = {}) {
    const r = await fetch(url, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } });
    let data = {}; try { data = await r.json(); } catch {}
    if (!r.ok) throw Object.assign(new Error(data.error || 'Error de conexión.'), { status: r.status, data });
    return data;
  }

  // ---------- Catálogo ----------
  async function loadCatalog() {
    try {
      shop = await getJSON('/api/catalog');
      live = new Map(shop.models.map(m => [m.id, m]));
      // Modelos del servidor → grilla y ficha (fotos nuevas con frente y espalda).
      for (const m of shop.models) {
        const list = photoModels[m.team] ??= [];
        const known = list.find(x => x.id === m.id);
        if (known) known.title = m.title;
        else list.push({ id: m.id, title: m.title, image: m.assets?.front ?? m.image, back: true });
        if (m.assets) detailAssets[m.id] = { front: m.assets.front, back: m.assets.back };
      }
    } catch (e) {
      live = new Map();
      qs('catalogNote').textContent = 'No pudimos cargar el stock. Recarga la página o escríbenos por WhatsApp.';
    }
    applyShop(); displayedGroup = undefined; render(); updateCart();
  }

  function applyShop() {
    if (!shop) return;
    const test = shop.payments?.test;
    const pay=shop.payments;
    qs('detailTrust').hidden=!pay;
    qs('detailSecureText').textContent=test?'Pago de prueba · sin cobros':'Pago seguro';
    qs('detailPaymentMethods').hidden=Boolean(test)||pay?.provider!=='mercadopago';
    qs('detailPaymentProvider').textContent=pay?.label??'';
    qs('topBar').textContent = test ? '¡Juege! · VISTA PREVIA · PAGOS DE PRUEBA, NO SE COBRA' : '¡Juege! · Camisetas de fútbol';
    const opts = '<option value="">Elige tu región</option>' + shop.zones.map(z => '<option value="' + esc(z.region) + '"' + (z.enabled ? '' : ' disabled') + '>' + esc(z.region) + (z.enabled ? '' : ' · sin despacho aún') + '</option>').join('');
    for (const id of ['shipRegion', 'formRegion']) { qs(id).innerHTML = opts; qs(id).value = region; }
    if (!shop.zones.some(z => z.region === region && z.enabled)) { region = ''; qs('shipRegion').value = ''; }
    const s = shop.store;
    if (s.despacho) qs('policyDespacho').textContent = s.despacho;
    if (s.cambios) qs('policyCambios').textContent = s.cambios;
    if (s.privacidad) qs('policyPrivacidad').textContent = s.privacidad;
    if (s.name) qs('footLegal').textContent = '¡Juege! · ' + s.name + (s.rut ? ' · RUT ' + s.rut : '') + (s.email ? ' · ' + s.email : '');
  }

  // ---------- Totales calculados por el servidor ----------
  const cartItems = () => cart.map(x => ({ model: x.model, size: x.size, qty: x.qty }));
  const baseUpdate = updateCart;
  updateCart = function () { baseUpdate(); qs('cartCouponBox').hidden = !cart.length; scheduleQuote(); };

  function scheduleQuote() {
    clearTimeout(quoteTimer);
    if (!cart.length) { quoteData = null; drawBill(); return; }
    quoteTimer = setTimeout(requestQuote, 120);
  }
  async function requestQuote() {
    if (live === null || !cart.length) return;
    const seq = ++quoteSeq;
    try {
      const q = await getJSON('/api/quote', { method: 'POST', body: JSON.stringify({ items: cartItems(), coupon, region }) });
      if (seq !== quoteSeq) return;
      quoteData = q;
      if (q.couponError && coupon) { qs('cartSavings').textContent = q.couponError; }
    } catch (e) { if (seq === quoteSeq) { quoteData = { error: e.message }; } }
    drawBill();
  }

  function row(label, value, cls = '') { return '<div class="total ' + cls + '"><span>' + label + '</span><span>' + value + '</span></div>'; }
  function drawBill() {
    const q = quoteData, bill = qs('cartBill'), note = qs('cartNote'), go = qs('goShip'), meter = qs('shipMeter');
    const ship = qs('shippingRule').closest('.cartShip');
    if (!cart.length) { bill.innerHTML = ''; note.textContent = ''; go.disabled = true; meter.value = 0; qs('shippingRule').textContent = ''; ship.dataset.unlocked = 'false'; return; }
    if (!q || q.error) { bill.innerHTML = row('Total', '…'); note.textContent = q?.error || 'Calculando…'; go.disabled = true; return; }
    const goal = shop?.freeShippingOver ?? 49990;
    meter.max = goal + 1; meter.value = Math.min(q.productsTotal, goal + 1);
    ship.dataset.unlocked = String(q.freeShipping);
    qs('shippingRule').textContent = q.freeShipping ? '¡Tu compra tiene envío gratis!' : 'Te faltan ' + money(q.missingForFree) + ' para el envío gratis.';
    const shipping = q.shipping == null ? (region ? 'No disponible' : 'Elige tu región') : q.shipping === 0 ? 'Gratis' : money(q.shipping);
    const carrier = q.carrier ? ' ' + esc(q.carrier) : '';
    bill.innerHTML = row('Productos', money(q.subtotal)) + (q.discount ? row('Descuento' + (q.coupon ? ' (' + esc(q.coupon) + ')' : ''), '−' + money(q.discount), 'discount') : '')
      + row('Envío' + carrier + (q.eta ? ' · ' + esc(q.eta) : ''), shipping) + row('Total', q.total == null ? '—' : money(q.total), 'net');
    qs('cartSavings').textContent = q.coupon ? 'Cupón ' + q.coupon + ' aplicado: −' + money(q.discount) + '.' : (coupon && q.couponError) || '';
    let msg = '', ok = true;
    if (q.problems.length) { ok = false; msg = 'Hay tallas sin stock suficiente en tu carrito. Ajusta las marcadas para continuar.'; }
    else if (q.total == null) { ok = false; msg = q.shippingNote; }
    else if (!shop?.payments) { ok = false; msg = 'El pago en línea aún no está habilitado. Puedes enviarnos este pedido por WhatsApp.'; }
    note.innerHTML = esc(msg) + (!shop?.payments && !q.problems.length ? ' <a class="waOrder" data-track="Pedir por WhatsApp (carrito)" data-wa-order target="_blank" rel="noopener" href="' + waLink(waText(q)) + '">Pedir por WhatsApp</a>' : '');
    go.disabled = !ok;
  }
  const waText = q => 'Hola ¡Juege!, quiero comprar:\n' + q.lines.map(l => '• ' + l.title + ' · Talla ' + l.size + ' × ' + l.qty + ' — ' + money(l.qty * l.unit_price)).join('\n') + (region ? '\nDespacho a: ' + region : '') + (q.total != null ? '\nTotal: ' + money(q.total) : '');

  const comunaOptions = (reg, selected = '', list) => { const communes = list?.length ? list : shop?.zones.find(x => x.region === reg)?.communes; return communes?.length ? '<option value="">Elige tu comuna</option>' + communes.map(c => '<option' + (c === selected ? ' selected' : '') + '>' + esc(c) + '</option>').join('') : ''; };
  qs('shipRegion').addEventListener('change', e => { region = e.target.value; ls.set(LS.region, region); qs('formRegion').value = region; requestQuote(); });
  qs('couponFormCart').addEventListener('submit', e => {
    e.preventDefault(); e.stopImmediatePropagation();
    coupon = qs('couponInput').value.trim().toUpperCase(); ls.set(LS.coupon, coupon);
    qs('cartSavings').textContent = coupon ? 'Validando cupón…' : ''; requestQuote();
  }, true);
  if (coupon) qs('couponInput').value = coupon;

  // ---------- Pasos del checkout ----------
  function showStep(n) {
    step = n;
    qs('items').hidden = n !== 1; qs('cartEndBox').hidden = n !== 1;
    qs('stepShip').hidden = n !== 2; qs('stepPay').hidden = n !== 3;
    document.querySelectorAll('.cartSteps li').forEach(li => li.toggleAttribute('aria-current', Number(li.dataset.step) === n));
    document.querySelectorAll('.cartSteps li[aria-current]').forEach(li => li.setAttribute('aria-current', 'step'));
    qs('cart').querySelector('.cartScroll').scrollTop = 0;
    if (qs('cart').open) track('paso_checkout', { elemento: ['carrito', 'despacho', 'pago'][n - 1], valor: quoteData?.total ?? null });
  }
  qs('cart').addEventListener('close', () => showStep(1));
  qs('cart').addEventListener('click', e => { const b = e.target.closest('[data-back-step]'); if (b) { showStep(Number(b.dataset.backStep)); if (step === 1) requestQuote(); } });
  function openShipping() {
    const f = qs('shipForm'), saved = ls.get(LS.customer, {});
    for (const k of ['name', 'email', 'phone']) if (!f.elements[k].value && saved[k]) f.elements[k].value = saved[k];
    f.elements.region.value = region; qs('shipFormMsg').textContent = ''; showStep(2);
    (f.querySelector('input:invalid, select:invalid') || f.elements.name).focus({ preventScroll: true });
  }
  qs('goShip').addEventListener('click', openShipping);
  qs('cart').addEventListener('click', e => { if (e.target.closest('[data-wa-order]')) track('pedido_whatsapp', { valor: quoteData?.total ?? null, now: true }); });
  qs('cart').addEventListener('juege:buy-now', async () => {
    if(!shop?.payments)return; // Sin pasarela: conserva el pedido por WhatsApp y la revisión del carrito.
    clearTimeout(quoteTimer);await requestQuote();
    if(qs('cart').open && quoteData && !quoteData.error && !quoteData.problems?.length)openShipping();
  });

  function customerData() { const c = Object.fromEntries(new FormData(qs('shipForm'))); c.phone = String(c.phone || '').replace(/[^\d+]/g, ''); if (/^9\d{8}$/.test(c.phone)) c.phone = '+56' + c.phone; return c; }
  qs('shipForm').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, c = customerData();
    f.elements.phone.setCustomValidity(/^\+?\d{8,12}$/.test(c.phone) ? '' : 'Escribe un teléfono válido, por ejemplo +56 9 1234 5678.');
    if (!f.reportValidity()) return;
    region = c.region; ls.set(LS.region, region); qs('shipRegion').value = region;
    ls.set(LS.customer, { ...ls.get(LS.customer, {}), name: c.name, email: c.email, phone: c.phone });
    qs('shipFormMsg').textContent = 'Calculando el total…';
    await requestQuote();
    const q = quoteData;
    if (!q || q.error || q.problems?.length || q.total == null) { qs('shipFormMsg').textContent = q?.shippingNote || q?.error || 'Revisa tu carrito.'; if (q?.problems?.length) showStep(1); return; }
    qs('shipFormMsg').textContent = ''; drawSummary(c, q); showStep(3); qs('payNow').focus({ preventScroll: true });
  });

  function drawSummary(c, q) {
    qs('paySummary').innerHTML = '<ul class="payLines">' + q.lines.map(l => '<li><span>' + esc(l.title) + ' · Talla ' + esc(l.size) + ' × ' + l.qty + '</span><b>' + money(l.qty * l.unit_price) + '</b></li>').join('') + '</ul>'
      + row('Productos', money(q.subtotal)) + (q.discount ? row('Descuento (' + esc(q.coupon) + ')', '−' + money(q.discount), 'discount') : '')
      + row('Envío a ' + esc(c.region) + (q.carrier ? ' · ' + esc(q.carrier) : '') + (q.eta ? ' · ' + esc(q.eta) : ''), q.shipping ? money(q.shipping) : 'Gratis') + row('Total a pagar', money(q.total), 'net grand')
      + '<p class="payAddress"><b>' + esc(c.name) + '</b><br>' + esc(c.email) + ' · ' + esc(c.phone) + '<br>Tu dirección te la pedimos apenas termines de pagar.</p>';
    qs('payNow').textContent = 'Pagar ' + money(q.total) + (shop?.payments ? ' · ' + shop.payments.label : '');
    qs('payNow').disabled = false; qs('payMsg').textContent = shop?.payments?.test ? 'Entorno de prueba: no se realizará ningún cobro.' : 'Te llevaremos al sitio seguro del medio de pago.';
  }

  qs('payNow').addEventListener('click', async () => {
    const q = quoteData, c = customerData();
    const sig = JSON.stringify([cartItems(), coupon, c]);
    if (!payKey || payKeyFor !== sig) { payKey = crypto.randomUUID(); payKeyFor = sig; } // reintento del mismo pedido = misma clave
    qs('payNow').disabled = true; qs('payMsg').textContent = 'Creando tu pedido…';
    track('iniciar_pago', { valor: q?.total ?? null, detalle: { medio: shop?.payments?.provider || null, unidades: cartItems().reduce((n, i) => n + i.qty, 0) }, now: true });
    try {
      const r = await getJSON('/api/checkout', { method: 'POST', body: JSON.stringify({ idempotencyKey: payKey, items: cartItems(), coupon, customer: c, expectedTotal: q.total }) });
      try { sessionStorage.setItem('juege-paying', r.code); } catch {}
      if (r.redirect) { qs('payMsg').textContent = 'Abriendo el pago…'; location.assign(r.redirect); return; }
      showOrder(r.code, r.token);
    } catch (e) {
      qs('payNow').disabled = false; payKey = null;
      qs('payMsg').textContent = e.message;
      if (e.data?.problems) { await loadCatalog(); showStep(1); qs('cartNote').textContent = e.message; }
      else if (e.data?.total) { await requestQuote(); drawSummary(c, quoteData); qs('payMsg').textContent = e.message; }
    }
  });

  // ---------- Estado del pedido (vuelta desde el pago) ----------
  const STATES = {
    paid: ['¡Pago confirmado!', 'ok'], pending_payment: ['Esperando la confirmación del pago', 'wait'], rejected: ['El pago fue rechazado', 'bad'],
    expired: ['El pedido venció sin pago', 'bad'], cancelled: ['Pedido cancelado', 'bad'], refunded: ['Pedido reembolsado', 'bad'],
  };
  const FULFILL = { por_preparar: 'Estamos preparando tu pedido.', preparado: 'Tu pedido está listo para despacho.', despachado: 'Tu pedido va en camino.', entregado: 'Pedido entregado.' };
  let pollTimer = 0, editingAddress = false, lastShown = '';
  function addressForm(o) {
    const saved = ls.get(LS.customer, {}), comuna = o.customer.comuna || saved.comuna || '', address = o.customer.address || (saved.comuna === comuna ? saved.address || '' : '');
    return '<form id="addressForm" class="addressAsk" novalidate><h3>' + (o.needsAddress ? '¿Dónde te la enviamos?' : 'Cambiar dirección') + '</h3>'
      + (o.needsAddress ? '<p class="dialogNote">Último paso: sin tu dirección no podemos despachar. Envío a ' + esc(o.customer.region) + '.</p>' : '')
      + '<label>Comuna<select name="comuna" required>' + comunaOptions(o.customer.region, comuna, o.communes) + '</select></label>'
      + '<label>Dirección<input name="address" autocomplete="street-address" required minlength="5" maxlength="160" placeholder="Calle, número, depto." value="' + esc(address) + '"></label>'
      + '<label>Indicaciones (opcional)<input name="notes" maxlength="300" value="' + esc(o.customer.notes || '') + '"></label>'
      + '<p class="dialogNote" id="addressMsg" role="status"></p><button class="checkout" type="submit">Guardar dirección</button></form>';
  }
  async function showOrder(code, token, tries = 0) {
    const dlg = qs('orderView'), body = qs('orderBody');
    if (!dlg.open) dlg.showModal();
    clearTimeout(pollTimer);
    let o;
    try { o = await getJSON('/api/order?code=' + encodeURIComponent(code) + '&t=' + encodeURIComponent(token)); }
    catch (e) { body.innerHTML = '<p>' + esc(e.message) + '</p>'; return; }
    // Mientras el cliente escribe su dirección, la actualización automática no borra el formulario.
    if (tries > 0 && qs('addressForm') && o.status === lastShown) { if (o.status === 'pending_payment' && o.paymentStatus !== 'pending' && tries < 40) pollTimer = setTimeout(() => showOrder(code, token, tries + 1), 3000); return; }
    lastShown = o.status;
    const [title, tone] = STATES[o.status] ?? [o.status, 'wait'];
    let lead = '';
    if (o.status === 'paid') lead = '¡Gracias por tu compra, ' + esc(o.customer.name.split(' ')[0]) + '! ' + FULFILL[o.fulfillment] + (o.tracking ? ' Seguimiento: <b>' + esc(o.tracking) + '</b>.' : '') + (o.emailSent ? ' Enviamos el detalle a ' + esc(o.customer.email) + '.' : ' Guarda el enlace de esta página para seguir tu pedido.');
    else if (o.status === 'pending_payment') lead = o.paymentStatus === 'pending' ? 'Tu medio de pago informó que el pago está pendiente. Te confirmaremos apenas se acredite; tus tallas quedan reservadas.' : 'Estamos esperando la confirmación del medio de pago. Esta página se actualiza sola.';
    else if (o.status === 'rejected') lead = 'No se realizó ningún cobro. Tus productos siguen en el carrito para intentarlo de nuevo.';
    else lead = 'No se realizó ningún cobro por este pedido.';
    const askAddress = o.addressEditable && (o.needsAddress || editingAddress);
    body.innerHTML = '<div class="orderState" data-tone="' + tone + '"><b>' + title + '</b><span>Pedido ' + esc(o.code) + '</span></div>'
      + (askAddress ? addressForm(o) : '') + '<p>' + lead + '</p>'
      + '<ul class="payLines">' + o.items.map(l => '<li><span>' + esc(l.title) + ' · Talla ' + esc(l.size) + ' × ' + l.qty + '</span><b>' + money(l.qty * l.unit_price) + '</b></li>').join('') + '</ul>'
      + row('Productos', money(o.subtotal)) + (o.discount ? row('Descuento', '−' + money(o.discount), 'discount') : '') + row('Envío', o.shipping ? money(o.shipping) : 'Gratis') + row(o.status === 'paid' ? 'Total pagado' : 'Total', money(o.total), 'net grand')
      + (o.needsAddress ? '' : '<p class="payAddress">Despacho a ' + esc(o.customer.address) + ', ' + esc(o.customer.comuna) + ', ' + esc(o.customer.region) + (o.addressEditable ? ' <button type="button" class="linkBtn" id="editAddress">Cambiar</button>' : '') + '</p>')
      + (o.status === 'rejected' ? '<button class="checkout" type="button" id="retryPay">Volver al carrito</button>' : '')
      + '<p><a class="waOrder" target="_blank" rel="noopener" href="' + waLink('Hola ¡Juege!, consulto por mi pedido ' + o.code) + '">¿Dudas? Escríbenos por WhatsApp</a></p>';
    qs('retryPay')?.addEventListener('click', () => { dlg.close(); bagOpen(); });
    qs('editAddress')?.addEventListener('click', () => { editingAddress = true; showOrder(code, token); });
    qs('addressForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target, a = Object.fromEntries(new FormData(f)), msg = qs('addressMsg'), btn = f.querySelector('button[type=submit]');
      if (!f.reportValidity()) return;
      btn.disabled = true; msg.textContent = 'Guardando…';
      try {
        await getJSON('/api/order?code=' + encodeURIComponent(code) + '&t=' + encodeURIComponent(token), { method: 'POST', body: JSON.stringify(a) });
        ls.set(LS.customer, { ...ls.get(LS.customer, {}), comuna: a.comuna, address: a.address });
        track('direccion_guardada', { now: true });
        editingAddress = false; showOrder(code, token);
      } catch (err) { btn.disabled = false; msg.textContent = err.message; }
    });
    if (askAddress && !qs('addressForm')?.elements.address.value) qs('addressForm')?.elements.comuna.focus({ preventScroll: true });
    if (o.status === 'paid') { const k = 'juege-medido-' + o.code; let done = false; try { done = localStorage.getItem(k); localStorage.setItem(k, '1'); } catch {} if (!done) track('compra', { valor: o.total, detalle: { unidades: o.items.reduce((n, i) => n + i.qty, 0), descuento: o.discount || 0 }, now: true }); }
    if (o.status === 'paid') { let paying = ''; try { paying = sessionStorage.getItem('juege-paying'); } catch {} if (paying === o.code) { cart = []; coupon = ''; ls.set(LS.coupon, ''); updateCart(); try { sessionStorage.removeItem('juege-paying'); } catch {} } }
    if (o.status === 'pending_payment' && o.paymentStatus !== 'pending' && tries < 40) pollTimer = setTimeout(() => showOrder(code, token, tries + 1), 3000);
  }
  qs('orderView').addEventListener('close', () => clearTimeout(pollTimer));
  closeAtBackdrop(qs('orderView'));

  // ---------- Administración ----------
  const admin = qs('admin'), pane = qs('adminPane'), nav = qs('adminNav');
  const TABS = [['summary', 'Resumen'], ['metrics', 'Clics y visitas'], ['orders', 'Pedidos'], ['products', 'Productos y stock'], ['shipping', 'Despacho'], ['coupons', 'Cupones'], ['store', 'Tienda y políticas']];
  const ST = { pending_payment: 'Esperando pago', paid: 'Pagado', rejected: 'Rechazado', expired: 'Vencido', cancelled: 'Cancelado', refunded: 'Reembolsado' };
  const FUL = { por_preparar: 'Por preparar', preparado: 'Preparado', despachado: 'Despachado', entregado: 'Entregado' };
  let tab = 'summary', orderFilter = '', productFilter = '', metricDays = 7;
  const A = (action, body) => getJSON('/api/admin?action=' + action, body ? { method: 'POST', body: JSON.stringify(body), headers: { 'X-Juege-Admin': '1' } } : {});
  const say = (t, bad = false) => { const f = qs('adminFeedback'); f.textContent = t; f.style.color = bad ? '#a5161f' : ''; };
  const dt = s => s ? new Date(s).toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' }) : '';
  const table = (head, rows, cls = '') => '<div class="tableWrap"><table class="adminTable ' + cls + '"><thead><tr>' + head.map(h => '<th scope="col">' + h + '</th>').join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';

  qs('openAdmin').addEventListener('click', openAdmin);
  async function openAdmin() {
    if (!admin.open) admin.showModal();
    say('');
    try { await A('session'); drawNav(); show(tab); } catch (e) { drawLogin(e.status === 503 ? e.message : ''); }
  }
  function drawNav() { nav.hidden = false; nav.innerHTML = TABS.map(([id, n]) => '<button type="button" data-tab="' + id + '" aria-current="' + (id === tab) + '">' + n + '</button>').join('') + '<button type="button" data-logout>Cerrar sesión</button>'; }
  function drawLogin(msg) {
    nav.hidden = true; nav.innerHTML = '';
    pane.innerHTML = '<h3>Ingresar al panel</h3>' + (msg ? '<p>' + esc(msg) + '</p>' : '') + '<form id="adminLogin"><label>Clave<input name="password" type="password" autocomplete="current-password" required></label><button>Entrar</button></form>';
    pane.querySelector('input').focus();
  }
  nav.addEventListener('click', async e => {
    if (e.target.closest('[data-logout]')) { await A('logout', {}).catch(() => {}); drawLogin(''); return; }
    const b = e.target.closest('[data-tab]'); if (!b) return; tab = b.dataset.tab; drawNav(); say(''); show(tab);
  });

  async function show(t, arg) {
    pane.innerHTML = '<p>Cargando…</p>';
    try {
      if (t === 'summary') {
        const d = await A('summary');
        qs('adminEnv').textContent = d.test ? '¡Juege! · PAGOS DE PRUEBA' : '¡Juege! · Panel';
        const c = Object.fromEntries(d.counts.map(x => [x.status, x]));
        pane.innerHTML = '<h3>Resumen</h3><div class="metrics">' + [['Pagados', c.paid?.n ?? 0], ['Ventas pagadas', money(c.paid?.total ?? 0)], ['Esperando pago', c.pending_payment?.n ?? 0], ['Con alerta', d.review], ['Pagados sin dirección', d.noAddress ?? 0]].map(([k, v]) => '<div>' + k + '<b>' + v + '</b></div>').join('') + '</div>'
          + '<h4>Lista para lanzar</h4><ul class="checklist">' + d.checklist.map(i => '<li data-ok="' + i.ok + '"><b>' + (i.ok ? '✓' : '✗') + ' ' + esc(i.label) + '</b><span>' + esc(i.detail) + '</span></li>').join('') + '</ul>';
      }
      if (t === 'metrics') {
        const d = await A('metrics&days=' + metricDays), T = d.totals, n = v => Number(v || 0).toLocaleString('es-CL');
        const top = d.funnel[0]?.sesiones || 0, pct = v => top ? Math.round(v / top * 100) + '%' : '—';
        const TIPO = { click: 'Clic', click_whatsapp: 'WhatsApp', click_salida: 'Salida a otro sitio' };
        const titles = Object.fromEntries((typeof products !== 'undefined' ? products : []).map(p => [p.id, p.club]));
        const csv = rows => 'data:text/csv;charset=utf-8,' + encodeURIComponent(rows.map(r => r.map(c => '"' + String(c ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""') + '"').join(';')).join('\n'));
        pane.innerHTML = '<h3>Clics y visitas</h3><label class="metricRange">Período<select id="metricDays">' + [[1, 'Últimas 24 horas'], [7, 'Últimos 7 días'], [30, 'Últimos 30 días'], [90, 'Últimos 90 días']].map(([v, l]) => '<option value="' + v + '"' + (v === metricDays ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label>'
          + '<div class="metrics">' + [['Visitantes', n(T.visitantes)], ['Visitas', n(T.visitas)], ['Clics', n(T.clics)], ['Compras', n(T.compras) + (T.vendido ? ' · ' + money(T.vendido) : '')]].map(([k, v]) => '<div>' + k + '<b>' + v + '</b></div>').join('') + '</div>'
          + '<h4>Embudo de compra (sesiones)</h4>' + table(['Paso', 'Sesiones', 'Del total'], d.funnel.map(f => '<tr><td>' + esc(f.label) + '</td><td>' + n(f.sesiones) + '</td><td>' + pct(f.sesiones) + '</td></tr>'))
          + '<h4>Lo que más tocan</h4><a class="linkBtn" data-metrics-csv download="juege-clics.csv" href="' + csv([['Elemento', 'Tipo', 'Zona', 'Clics', 'Sesiones'], ...d.clicks.map(c => [c.elemento, TIPO[c.tipo] || c.tipo, c.zona, c.n, c.sesiones])]) + '">Descargar en CSV</a>'
          + (d.clicks.length ? table(['Botón o enlace', 'Dónde', 'Clics', 'Sesiones'], d.clicks.map(c => '<tr><td>' + esc(c.elemento) + (c.tipo !== 'click' ? ' <small>(' + (TIPO[c.tipo] || c.tipo) + ')</small>' : '') + '</td><td>' + esc(c.zona || '—') + '</td><td>' + n(c.n) + '</td><td>' + n(c.sesiones) + '</td></tr>')) : '<p>Todavía no hay clics registrados en este período.</p>')
          + '<h4>Pantallas abiertas</h4>' + (d.screens.length ? table(['Pantalla', 'Veces', 'Sesiones'], d.screens.map(s => '<tr><td>' + esc(s.elemento) + '</td><td>' + n(s.n) + '</td><td>' + n(s.sesiones) + '</td></tr>')) : '<p>Sin datos aún.</p>')
          + '<h4>Camisetas más vistas</h4>' + (d.products.length ? table(['Camiseta', 'Vistas', 'Agregadas al carrito'], d.products.map(p => '<tr><td>' + esc(p.titulo || p.producto) + '</td><td>' + n(p.vistas) + '</td><td>' + n(p.agregadas) + '</td></tr>')) : '<p>Sin datos aún.</p>')
          + '<h4>Equipos elegidos o buscados</h4>' + (d.teams.length ? table(['Equipo', 'Veces'], d.teams.map(x => '<tr><td>' + esc(titles[x.equipo] || x.equipo) + '</td><td>' + n(x.n) + '</td></tr>')) : '<p>Sin datos aún.</p>')
          + '<h4>De dónde llegan</h4>' + table(['Origen', 'Sesiones', 'Con pedido'], d.sources.map(s => '<tr><td>' + esc(s.plataforma) + '</td><td>' + n(s.sesiones) + '</td><td>' + n(s.con_pedido) + '</td></tr>'))
          + (d.campaigns.length ? '<h4>Campañas (utm_campaign)</h4>' + table(['Campaña', 'Plataforma', 'Sesiones'], d.campaigns.map(c => '<tr><td>' + esc(c.campana) + '</td><td>' + esc(c.plataforma) + '</td><td>' + n(c.sesiones) + '</td></tr>')) : '')
          + '<h4>Dispositivo</h4>' + table(['Dispositivo', 'Sesiones'], d.devices.map(x => '<tr><td>' + esc(x.dispositivo) + '</td><td>' + n(x.sesiones) + '</td></tr>'))
          + '<h4>Hasta dónde bajan</h4>' + table(['Bajaron hasta', 'Sesiones'], d.scroll.map(x => '<tr><td>' + x.hasta + '% de la página</td><td>' + n(x.sesiones) + '</td></tr>'))
          + '<h4>Por día</h4>' + table(['Día', 'Visitantes', 'Clics'], d.byDay.map(x => '<tr><td>' + esc(x.dia) + '</td><td>' + n(x.visitantes) + '</td><td>' + n(x.clics) + '</td></tr>'))
          + '<p class="adminCaption">Medición anónima: no se guardan nombres, correos, teléfonos, direcciones ni lo que se escribe en los formularios. El panel no se mide.</p>';
      }
      if (t === 'orders') {
        const d = await A('orders' + (orderFilter ? '&status=' + orderFilter : ''));
        pane.innerHTML = '<h3>Pedidos</h3><label>Estado<select id="orderFilter"><option value="">Todos</option>' + Object.entries(ST).map(([k, v]) => '<option value="' + k + '"' + (k === orderFilter ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></label>'
          + (d.orders.length ? table(['Pedido', 'Fecha', 'Cliente', 'Estado', 'Despacho', 'Total'], d.orders.map(o => '<tr><td><button type="button" class="linkBtn" data-order="' + o.id + '">' + esc(o.code) + '</button>' + (o.review && o.review !== 'resuelto' ? ' <span class="flag">⚠ ' + esc(o.review) + '</span>' : '') + (o.needsAddress && ['paid', 'pending_payment'].includes(o.status) ? ' <span class="flag">⚠ falta dirección</span>' : '') + '</td><td>' + dt(o.created_at) + '</td><td>' + esc(o.customer.name) + '<br><small>' + esc(o.customer.comuna || o.customer.region) + '</small></td><td>' + (ST[o.status] ?? o.status) + (o.payment_status === 'pending' && o.status === 'pending_payment' ? ' (pago pendiente)' : '') + '</td><td>' + (o.status === 'paid' ? FUL[o.fulfillment] : '—') + '</td><td>' + money(o.total) + '</td></tr>'), 'ordersTable') : '<p>Aún no hay pedidos.</p>');
      }
      if (t === 'order') {
        const { order: o, items, log, outbox } = await A('order&id=' + encodeURIComponent(arg));
        const c = o.customer, phone = c.phone.replace(/\D/g, '');
        const mail = outbox.find(m => m.kind === 'confirmacion');
        pane.innerHTML = '<p><button type="button" class="linkBtn" data-tab-back="orders">← Pedidos</button></p><h3>Pedido ' + esc(o.code) + ' · ' + (ST[o.status] ?? o.status) + '</h3>'
          + (o.review && o.review !== 'resuelto' ? '<p class="flag">⚠ Revisar: ' + esc(o.review) + '</p>' : '')
          + table(['Camiseta', 'Talla', 'Cant.', 'Precio'], items.map(i => '<tr><td>' + esc(i.title) + '<br><small>' + esc(i.model_id) + '</small></td><td>' + esc(i.size) + '</td><td>' + i.qty + '</td><td>' + money(i.unit_price * i.qty) + '</td></tr>'))
          + '<div class="metrics"><div>Productos<b>' + money(o.subtotal) + '</b></div><div>Descuento<b>' + (o.discount ? '−' + money(o.discount) + ' ' + esc(o.coupon_code || '') : '—') + '</b></div><div>Envío<b>' + (o.shipping ? money(o.shipping) : 'Gratis') + '</b></div><div>Total<b>' + money(o.total) + '</b></div></div>'
          + '<h4>Cliente y despacho</h4><p><b>' + esc(c.name) + '</b><br>' + (c.address && c.comuna ? esc(c.address) + ', ' + esc(c.comuna) + ', ' + esc(c.region) : '<span class="flag">⚠ Falta la dirección</span> · región ' + esc(c.region)) + (c.notes ? '<br>Indicaciones: ' + esc(c.notes) : '') + '<br>' + esc(c.email) + ' · <a href="tel:' + esc(c.phone) + '">' + esc(c.phone) + '</a></p>'
          + (c.address && c.comuna ? '' : '<p>El cliente pagó y todavía no deja su dirección. No se puede preparar el despacho hasta tenerla. <a class="waOrder" target="_blank" rel="noopener" href="https://wa.me/' + phone + '?text=' + encodeURIComponent('Hola ' + c.name.split(' ')[0] + ', gracias por tu compra en ¡Juege! (pedido ' + o.code + '). Para despacharlo nos falta tu dirección: comuna, calle, número y depto. Puedes respondernos aquí o completarla en ' + location.origin + '/?pedido=' + o.code + '&t=' + o.token) + '">Pedir la dirección por WhatsApp</a></p>')
          + '<p>Pago: ' + esc(o.provider) + (o.provider_ref ? ' · ' + esc(o.provider_ref) : '') + (o.paid_at ? ' · pagado ' + dt(o.paid_at) : '') + '</p>'
          + '<form id="fulfillForm" data-id="' + o.id + '"><div class="adminInputs"><label>Despacho<select name="fulfillment"' + (o.status === 'paid' ? '' : ' disabled') + '>' + Object.entries(FUL).map(([k, v]) => '<option value="' + k + '"' + (k === o.fulfillment ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></label><label>N° de seguimiento<input name="tracking" value="' + esc(o.tracking || '') + '"></label></div><label>Nota interna<input name="admin_note" value="' + esc(o.admin_note || '') + '"></label>' + (o.review && o.review !== 'resuelto' ? '<label class="check"><input type="checkbox" name="resolveReview"> Marcar alerta como resuelta</label>' : '') + '<button>Guardar</button></form>'
          + '<h4>Confirmación al cliente</h4>' + (mail ? '<p>Correo a ' + esc(mail.to_addr) + ': <b>' + esc(mail.status) + '</b>' + (mail.error ? ' (' + esc(mail.error) + ')' : '') + '</p><details><summary>Ver mensaje</summary><pre class="mailBody">' + esc(mail.body) + '</pre></details>'
            + '<p><a class="waOrder" target="_blank" rel="noopener" href="https://wa.me/' + phone + '?text=' + encodeURIComponent(mail.body) + '">Enviar confirmación por WhatsApp</a> ' + (mail.status !== 'enviado' ? '<button type="button" data-mark-sent="' + mail.id + '">Marcar como enviada</button>' : '') + '</p>' : '<p>Se genera cuando el pago queda confirmado.</p>')
          + '<h4>Historial</h4><ul class="orderLog">' + log.map(l => '<li><small>' + dt(l.at) + '</small> ' + esc(l.msg) + '</li>').join('') + '</ul>';
      }
      if (t === 'products') {
        const d = await A('products');
        const held = {}; for (const r of d.reserved) held[r.model_id + '|' + r.size] = r.qty;
        const rows = d.products.filter(p => !productFilter || (p.title + ' ' + p.club).toLowerCase().includes(productFilter));
        pane.innerHTML = '<h3>Productos y stock</h3><p>Un modelo aparece en la tienda solo si está <b>publicado</b>, tiene <b>precio</b> y al menos una talla con stock. El stock que ves ya descuenta las unidades reservadas en pedidos esperando pago.</p><label>Buscar<input id="productFilter" value="' + esc(productFilter) + '" placeholder="Equipo o modelo"></label>'
          + rows.map(p => '<form class="productRow" data-id="' + esc(p.id) + '"><img src="/jerseys/' + esc(p.assets?.front ?? p.image) + '" alt="" loading="lazy"><div><label>Nombre<input name="title" value="' + esc(p.title) + '" maxlength="90"></label><small>' + esc(p.club) + ' · ' + esc(p.id) + '</small>'
            + '<div class="adminInputs"><label>Precio CLP<input name="price" type="number" min="1000" step="1" value="' + (p.price ?? '') + '" placeholder="Sin precio"></label><label class="check"><input type="checkbox" name="active"' + (p.active ? ' checked' : '') + '> Publicado</label></div>'
            + '<div class="stockGrid">' + p.sizes.map(s => '<label>' + s.size + '<input name="stock_' + s.size + '" type="number" min="0" max="9999" value="' + s.stock + '">' + (held[p.id + '|' + s.size] ? '<small>+' + held[p.id + '|' + s.size] + ' reservadas</small>' : '') + '</label>').join('') + '</div><button>Guardar</button></div></form>').join('');
      }
      if (t === 'shipping') {
        const d = await A('shipping');
        pane.innerHTML = '<h3>Despacho por región</h3><p>Solo se puede comprar con despacho a regiones habilitadas. El envío es gratis cuando los productos, después de descuentos, suman más de $49.990.</p><form id="shipAdmin">'
          + table(['Región', 'Habilitada', '1 camiseta', '2 o más', 'Transportista', 'Plazo'], d.zones.map(z => '<tr data-region="' + esc(z.region) + '"><td>' + esc(z.region) + '</td><td><input type="checkbox" name="enabled"' + (z.enabled ? ' checked' : '') + ' aria-label="Habilitar ' + esc(z.region) + '"></td><td><input type="number" name="fee" min="0" step="1" value="' + z.fee + '" aria-label="Costo 1 camiseta ' + esc(z.region) + '"></td><td><input type="number" name="fee_multi" min="0" step="1" value="' + z.fee_multi + '" aria-label="Costo 2 o más ' + esc(z.region) + '"></td><td><input name="carrier" value="' + esc(z.carrier) + '" aria-label="Transportista ' + esc(z.region) + '"></td><td><input name="eta" value="' + esc(z.eta) + '" placeholder="Ej: 2 a 4 días hábiles" aria-label="Plazo ' + esc(z.region) + '"></td></tr>')) + '<button>Guardar despacho</button></form>';
      }
      if (t === 'coupons') {
        const d = await A('coupons');
        pane.innerHTML = '<h3>Cupones</h3><form id="couponAdmin"><div class="adminInputs"><label>Código<input name="code" required maxlength="24" pattern="[A-Za-z0-9_-]{3,24}"></label><label>Tipo<select name="kind"><option value="pct">Porcentaje</option><option value="amount">Monto fijo CLP</option></select></label><label>Valor<input name="value" type="number" min="1" required></label><label>Compra mínima CLP<input name="min_subtotal" type="number" min="0" value="0"></label><label>Usos máximos<input name="max_uses" type="number" min="1" placeholder="Sin límite"></label><label>Vence<input name="expires_at" type="date"></label></div><label class="check"><input type="checkbox" name="active" checked> Activo</label><button>Guardar cupón</button></form>'
          + (d.coupons.length ? table(['Código', 'Descuento', 'Usos', 'Estado'], d.coupons.map(c => '<tr><td>' + esc(c.code) + '</td><td>' + (c.kind === 'pct' ? c.value + '%' : money(c.value)) + (c.min_subtotal ? ' desde ' + money(c.min_subtotal) : '') + '</td><td>' + c.uses + (c.max_uses ? ' / ' + c.max_uses : '') + '</td><td>' + (c.active ? 'Activo' : 'Inactivo') + (c.expires_at ? ' · vence ' + dt(c.expires_at) : '') + '</td></tr>')) : '<p>No hay cupones.</p>');
      }
      if (t === 'store') {
        const { store: s } = await A('store');
        const ta = (n, l) => '<label>' + l + '<textarea name="' + n + '" rows="5">' + esc(s[n]) + '</textarea></label>';
        pane.innerHTML = '<h3>Tienda y políticas</h3><form id="storeAdmin"><div class="adminInputs"><label>Razón social o nombre del vendedor<input name="legal_name" value="' + esc(s.legal_name) + '"></label><label>RUT<input name="rut" value="' + esc(s.rut) + '"></label><label>Correo de contacto<input name="email" type="email" value="' + esc(s.email) + '"></label><label>Dirección comercial<input name="address" value="' + esc(s.address) + '"></label></div>'
          + ta('despacho', 'Política de despacho (se publica al pie)') + ta('cambios', 'Cambios y devoluciones (se publica al pie)') + ta('privacidad', 'Privacidad (se publica al pie)')
          + '<label class="check"><input type="checkbox" name="policies_reviewed"' + (s.policies_reviewed ? ' checked' : '') + '> Revisé las políticas y las apruebo para publicar</label><label class="check"><input type="checkbox" name="photo_rights"' + (s.photo_rights ? ' checked' : '') + '> Confirmo que tengo derecho a usar las fotos publicadas</label><label class="check"><input type="checkbox" name="brand_rights"' + (s.brand_rights ? ' checked' : '') + '> Confirmo que puedo vender estas camisetas con las marcas y escudos que muestran</label><button>Guardar</button></form>';
      }
    } catch (e) { if (e.status === 401) return drawLogin(''); pane.innerHTML = '<p class="flag">' + esc(e.message) + '</p>'; }
  }

  pane.addEventListener('click', async e => {
    const o = e.target.closest('[data-order]'); if (o) return show('order', o.dataset.order);
    if (e.target.closest('[data-tab-back]')) return show('orders');
    const m = e.target.closest('[data-mark-sent]');
    if (m) { await A('outbox.sent', { id: Number(m.dataset.markSent) }); say('Confirmación marcada como enviada.'); show('order', pane.querySelector('#fulfillForm').dataset.id); }
  });
  pane.addEventListener('change', e => { if (e.target.id === 'orderFilter') { orderFilter = e.target.value; show('orders'); } if (e.target.id === 'metricDays') { metricDays = Number(e.target.value); show('metrics'); } });
  pane.addEventListener('input', e => { if (e.target.id === 'productFilter') { productFilter = e.target.value.trim().toLowerCase(); clearTimeout(e.target._t); e.target._t = setTimeout(() => show('products').then(() => { const f = qs('productFilter'); f?.focus(); f?.setSelectionRange(f.value.length, f.value.length); }), 350); } });
  pane.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, v = Object.fromEntries(new FormData(f));
    try {
      if (f.id === 'adminLogin') { await A('login', { password: v.password }); drawNav(); show(tab); return; }
      if (f.classList.contains('productRow')) {
        const stock = {}, stockBase = {}, btn = f.querySelector('button');
        for (const i of f.querySelectorAll('[name^=stock_]')) { const s = i.name.slice(6); stock[s] = Number(i.value || 0); stockBase[s] = Number(i.defaultValue); }
        btn.disabled = true;
        try {
          await A('product.update', { id: f.dataset.id, title: v.title, price: v.price === '' ? null : Number(v.price), active: Boolean(v.active), stock, stockBase });
          for (const s in stock) f.elements['stock_' + s].defaultValue = stock[s];
        } catch (err) {
          if (err.data?.size) { const i = f.elements['stock_' + err.data.size]; i.defaultValue = i.value = err.data.stock; }
          throw err;
        } finally { btn.disabled = false; }
        say('Guardado: ' + v.title + '.'); loadCatalog(); return;
      }
      if (f.id === 'fulfillForm') { await A('order.update', { id: f.dataset.id, fulfillment: v.fulfillment, tracking: v.tracking, admin_note: v.admin_note, resolveReview: Boolean(v.resolveReview) }); say('Pedido actualizado.'); return show('order', f.dataset.id); }
      if (f.id === 'shipAdmin') {
        const zones = [...f.querySelectorAll('tr[data-region]')].map(r => ({ region: r.dataset.region, enabled: r.querySelector('[name=enabled]').checked, fee: Number(r.querySelector('[name=fee]').value || 0), fee_multi: Number(r.querySelector('[name=fee_multi]').value || 0), carrier: r.querySelector('[name=carrier]').value, eta: r.querySelector('[name=eta]').value }));
        await A('shipping.update', { zones }); say('Despacho guardado.'); loadCatalog(); return;
      }
      if (f.id === 'couponAdmin') { await A('coupon.save', { ...v, value: Number(v.value), min_subtotal: Number(v.min_subtotal || 0), max_uses: v.max_uses ? Number(v.max_uses) : null, active: Boolean(v.active), expires_at: v.expires_at || null }); say('Cupón guardado.'); return show('coupons'); }
      if (f.id === 'storeAdmin') { await A('store.save', { ...v, photo_rights: Boolean(v.photo_rights), brand_rights: Boolean(v.brand_rights), policies_reviewed: Boolean(v.policies_reviewed) }); say('Datos de la tienda guardados.'); loadCatalog(); return; }
    } catch (err) { if (f.id === 'adminLogin') { pane.querySelector('p.flag')?.remove(); f.insertAdjacentHTML('beforebegin', '<p class="flag">' + esc(err.message) + '</p>'); } else say(err.message, true); }
  });

  // ---------- Inicio ----------
  const params = new URLSearchParams(location.search);
  loadCatalog().then(() => {
    if (params.get('pedido') && params.get('t')) showOrder(params.get('pedido'), params.get('t'));
    if (params.has('admin')) openAdmin();
  });
})();
