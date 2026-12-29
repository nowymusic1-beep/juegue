// ¡Juege! · Detalles futboleros: íconos, cargas, animaciones y diálogos (propuestas elegidas el 29 dic 2026).
// Se carga después de tienda.js y solo envuelve funciones que ya existen (render, updateCart, addToBag, showAudience).
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const quiet = () => calm.matches;
  const track = (tipo, data) => { try { window.juegeTrack?.(tipo, data); } catch {} };
  const BALL = '<svg viewBox="0 0 24 24" aria-hidden="true" class="fjBallSvg"><path d="M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z"/><path class="fjPatch" d="M12 7.5l3.8 2.8-1.5 4.4H9.7L8.2 10.3z"/><path d="M12 3v4.5M15.8 10.3l4.6-1.5M14.3 14.7l2.8 3.9M9.7 14.7l-2.8 3.9M8.2 10.3L3.6 8.8"/></svg>';
  const ICON = {
    ball: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z"/><path d="M12 7.5l3.8 2.8-1.5 4.4H9.7L8.2 10.3z"/><path d="M12 3v4.5M15.8 10.3l4.6-1.5M14.3 14.7l2.8 3.9M9.7 14.7l-2.8 3.9M8.2 10.3L3.6 8.8"/></svg>',
    shirt: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3L3 6l2 4 2-1v12h10V9l2 1 2-4-5-3c-.5 1.6-2 2.5-4 2.5S8.5 4.6 8 3z"/></svg>',
    card: '<svg viewBox="0 0 24 24" aria-hidden="true" class="fjFilled"><path d="M7.5 4.5l7-1.8 3.7 14.3-7 1.8z"/></svg>',
    goal: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19V6h18v13"/><path d="M6 9h12M6 9v10M18 9v10M9 9v10M12 9v10M15 9v10M6 14h12"/></svg>',
    whistle: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7a5 5 0 1 0 5 5V9.5h6.5V7z"/><path d="M9 10.5a1.5 1.5 0 1 1 0 3a1.5 1.5 0 1 1 0-3z"/><path d="M13 3.5l.8 1.8"/></svg>'
  };

  // Capa superior: los diálogos abiertos con showModal quedan encima de todo, así que la pelota y los avisos usan un popover.
  const layer = document.createElement('div');
  layer.className = 'fjLayer';
  const canPop = typeof layer.showPopover === 'function';
  if (canPop) layer.setAttribute('popover', 'manual');
  document.body.append(layer);
  function raise() {
    if (canPop) { try { if (layer.matches(':popover-open')) layer.hidePopover(); layer.showPopover(); } catch {} return layer; }
    const open = [...document.querySelectorAll('dialog[open]')].pop();
    (open || document.body).append(layer); return layer;
  }

  // ---------- Animación 1 · Pelota al carro ----------
  let lastPoint = null;
  addEventListener('pointerdown', e => { lastPoint = { x: e.clientX, y: e.clientY, t: Date.now() }; }, true);
  function flyBall() {
    if (quiet()) return bumpCount();
    const from = lastPoint && Date.now() - lastPoint.t < 4000 ? lastPoint : { x: innerWidth / 2, y: innerHeight * .7 };
    requestAnimationFrame(() => {
      const cart = $('cart');
      const target = (cart?.open && cart.querySelector('#cartTitle svg')) || $('bag');
      const r = target?.getBoundingClientRect();
      if (!r || !r.width) return bumpCount();
      const ball = document.createElement('span');
      ball.className = 'fjFly'; ball.innerHTML = BALL;
      raise().append(ball);
      const dx = r.left + r.width / 2 - from.x, dy = r.top + r.height / 2 - from.y;
      const peak = Math.min(dy, 0) - 90;
      const anim = ball.animate([
        { transform: `translate(${from.x - 16}px,${from.y - 16}px) scale(1) rotate(0)`, opacity: 1 },
        { transform: `translate(${from.x - 16 + dx * .5}px,${from.y - 16 + peak}px) scale(.85) rotate(300deg)`, opacity: 1, offset: .45 },
        { transform: `translate(${from.x - 16 + dx}px,${from.y - 16 + dy}px) scale(.35) rotate(620deg)`, opacity: 1, offset: .92 },
        { transform: `translate(${from.x - 16 + dx}px,${from.y - 16 + dy}px) scale(.2) rotate(640deg)`, opacity: 0 }
      ], { duration: 700, easing: 'cubic-bezier(.35,0,.5,1)' });
      anim.onfinish = () => { ball.remove(); bumpCount(); };
    });
  }
  function bumpCount() {
    const c = $('count'); if (!c || quiet()) return;
    c.classList.remove('fjPop'); void c.offsetWidth; c.classList.add('fjPop');
  }

  // ---------- Diálogo 1 · Agregado al carro (aviso arriba del carrito) ----------
  const added = document.createElement('div');
  added.className = 'fjAdded'; added.setAttribute('role', 'status'); added.hidden = true;
  $('items')?.before(added);
  let addedTimer = 0;
  function showAdded(title, size) {
    added.innerHTML = '<span class="fjBadge fjGold">' + ICON.shirt + '</span><div><b>¡Golazo! Ya está en tu carro</b><small>' + esc(title) + ' · Talla ' + esc(size) + '</small></div>';
    added.hidden = false; added.classList.remove('fjIn'); void added.offsetWidth; added.classList.add('fjIn');
    clearTimeout(addedTimer); addedTimer = setTimeout(() => { added.hidden = true; }, 3500);
  }
  if (typeof addToBag === 'function') {
    const baseAdd = addToBag;
    addToBag = function (p, m, size) {
      const ok = baseAdd.apply(this, arguments);
      if (ok) { showAdded(m?.title ?? p?.name ?? 'Camiseta', size); flyBall(); }
      return ok;
    };
  }

  // ---------- Diálogo 5 · Carro vacío ----------
  if (typeof updateCart === 'function') {
    const baseCart = updateCart;
    updateCart = function () {
      const out = baseCart.apply(this, arguments);
      const empty = $('items')?.querySelector('.emptyCart');
      if (empty && !empty.dataset.fj) {
        empty.dataset.fj = '1';
        empty.innerHTML = '<span class="fjBadge fjDash">' + ICON.ball + '</span><b class="fjTitle">La cancha está libre</b><span>Tu carrito está vacío. Elige un equipo y arma tu pedido.</span><button type="button" class="fjBtn fjGoldBtn" data-fj-shop>Ver camisetas</button>';
      }
      if (!cart.length) added.hidden = true;
      return out;
    };
  }
  document.addEventListener('click', e => {
    if (!e.target.closest('[data-fj-shop]')) return;
    $('cart')?.close();
    (typeof showAdults === 'function') && showAdults();
    $('catalogo')?.scrollIntoView({ behavior: quiet() ? 'auto' : 'smooth', block: 'start' });
  });

  // ---------- Carga 4 · Fichas en blanco mientras llega el catálogo ----------
  const skeleton = n => Array.from({ length: n }, () => '<div class="fjSkel" aria-hidden="true"><i></i><i></i><i></i></div>').join('') + '<p class="sr">Cargando camisetas…</p>';
  if (typeof render === 'function') {
    const baseRender = render;
    render = function () {
      const out = baseRender.apply(this, arguments);
      if (live === null) {
        for (const [id, n] of [['tribunaGrid', 6], ['kidsGrid', 4]]) {
          const g = $(id) || (id === 'tribunaGrid' ? document.querySelector('#catalogo .products') : null);
          if (g && g.querySelector('.tribunaEmpty')) g.innerHTML = skeleton(n);
        }
      }
      return out;
    };
    if (live === null) render();
  }

  // ---------- Carga 2 · Minuto a minuto (barra de progreso en las esperas del checkout) ----------
  function progressFor(msg) {
    if (!msg) return;
    const bar = document.createElement('div');
    bar.className = 'fjMatch'; bar.hidden = true; bar.setAttribute('aria-hidden', 'true');
    bar.innerHTML = '<span class="fjPitch"></span><span class="fjHalf"></span><span class="fjRoll">' + BALL + '</span>';
    msg.after(bar);
    const sync = () => { bar.hidden = !/…\s*$/.test(msg.textContent || ''); };
    new MutationObserver(sync).observe(msg, { childList: true, characterData: true, subtree: true });
    sync();
  }
  ['shipFormMsg', 'payMsg', 'cartSavings'].forEach(id => progressFor($(id)));

  // ---------- Carga 3 · Penal mientras se abre el pedido ----------
  const PENAL = '<div class="fjPenal" role="status"><div class="fjGoalBox">' + ICON.goal + '<span class="fjShot">' + BALL + '</span></div><p>Buscando tu pedido…</p></div>';
  const orderView = $('orderView'), orderBody = $('orderBody');
  if (orderView && orderBody) {
    new MutationObserver(() => {
      if (orderView.open && !orderView.dataset.fjSeen) { orderView.dataset.fjSeen = '1'; orderBody.innerHTML = PENAL; }
      if (!orderView.open) delete orderView.dataset.fjSeen;
    }).observe(orderView, { attributes: true, attributeFilter: ['open'] });
    // Animación 3 · ¡GOOOL! cuando el pago queda confirmado.
    new MutationObserver(() => {
      const ok = orderBody.querySelector('.orderState[data-tone=ok]');
      if (ok && !ok.dataset.fj) { ok.dataset.fj = '1'; goal(orderView); }
    }).observe(orderBody, { childList: true, subtree: true });
  }

  // ---------- Animación 3 · ¡GOOOL! ----------
  function goal(host) {
    const box = document.createElement('div');
    box.className = 'fjGol'; box.setAttribute('aria-hidden', 'true');
    const colors = ['#fbd966', '#69caff', '#ff6b80', '#a2f1c4'];
    box.innerHTML = '<b>¡GOOOL!</b>' + (quiet() ? '' : Array.from({ length: 14 }, (_, i) => '<i style="left:' + (4 + i * 6.8) + '%;background:' + colors[i % 4] + ';animation-delay:' + (-(i * 137 % 900) / 1000) + 's"></i>').join(''));
    (host || raise()).append(box);
    setTimeout(() => box.remove(), quiet() ? 1400 : 2200);
  }

  // ---------- Diálogo 4 · Pedido a WhatsApp, con penal y gol ----------
  const sent = document.createElement('dialog');
  sent.className = 'fjDialog fjOk'; sent.setAttribute('aria-labelledby', 'fjSentTitle');
  sent.innerHTML = '<form method="dialog" class="fjClose"><button type="submit" aria-label="Cerrar">×</button></form>'
    + '<div class="fjGoalBox fjBig">' + ICON.goal + '<span class="fjShot">' + BALL + '</span></div>'
    + '<h2 id="fjSentTitle">¡Gol! Tu pedido va a WhatsApp</h2><p>Envía el mensaje en WhatsApp y te respondemos para coordinar el pago y el despacho.</p>'
    + '<form method="dialog"><button type="submit" class="fjBtn fjGreenBtn">Volver a la tienda</button></form>';
  document.body.append(sent);
  document.addEventListener('click', e => {
    if (!e.target.closest('#cart [data-wa-order]')) return;
    setTimeout(() => { if (!sent.open) { sent.showModal(); goal(sent); } }, 250);
  });

  // ---------- Diálogo 2 · ¿Quitar del carro? ----------
  const ask = document.createElement('dialog');
  ask.className = 'fjDialog fjBad'; ask.setAttribute('aria-labelledby', 'fjAskTitle');
  ask.innerHTML = '<div class="fjRow"><span class="fjBadge fjRed">' + ICON.card + '</span><div><h2 id="fjAskTitle">¿Sacamos esta camiseta?</h2><p id="fjAskText">Se va del carro. Puedes volver a agregarla.</p></div></div>'
    + '<form method="dialog" class="fjPair"><button type="submit" value="keep" class="fjBtn fjLineBtn" autofocus>Dejarla</button><button type="submit" value="remove" class="fjBtn fjRedBtn">Quitar</button></form>';
  document.body.append(ask);
  let pending = null, letGo = false;
  $('items')?.addEventListener('click', e => {
    const b = e.target.closest('button[data-cart-op="remove"]');
    if (!b || letGo) return;
    e.preventDefault(); e.stopImmediatePropagation();
    pending = b.dataset.index;
    const x = cart[Number(pending)];
    $('fjAskText').textContent = x ? 'Talla ' + x.size + '. Se va del carro y puedes volver a agregarla.' : 'Se va del carro. Puedes volver a agregarla.';
    ask.returnValue = ''; ask.showModal();
  }, true);
  ask.addEventListener('close', () => {
    const i = pending; pending = null;
    const btn = i != null && $('items')?.querySelector('button[data-cart-op="remove"][data-index="' + i + '"]');
    if (ask.returnValue === 'remove' && btn) { letGo = true; btn.click(); letGo = false; track('quitar_confirmado', {}); }
    else btn?.focus({ preventScroll: true });
  });

  // ---------- Diálogo 3 + Animación 4 · Tarjeta amarilla bajo el campo ----------
  const form = $('shipForm');
  if (form) {
    form.addEventListener('invalid', e => {
      const f = e.target; if (!f.matches('input,select')) return;
      const holder = f.closest('label') || f;
      let note = holder.nextElementSibling?.classList?.contains('fjYellow') ? holder.nextElementSibling : null;
      if (!note) { note = document.createElement('p'); note.className = 'fjYellow'; note.id = 'fjErr-' + (f.name || Math.random().toString(36).slice(2)); holder.after(note); }
      note.innerHTML = ICON.card + '<span><b>Tarjeta amarilla:</b> ' + esc(f.validationMessage || 'Revisa este dato.') + '</span>';
      f.setAttribute('aria-describedby', note.id);
      f.classList.add('fjFoul');
      note.classList.remove('fjShake'); void note.offsetWidth; if (!quiet()) note.classList.add('fjShake');
    }, true);
    form.addEventListener('input', e => {
      const f = e.target; if (!f.classList?.contains('fjFoul')) return;
      if (f.validity.customError) f.setCustomValidity(''); // tienda.js la vuelve a calcular al enviar
      if (!f.checkValidity()) return;
      f.classList.remove('fjFoul'); f.removeAttribute('aria-describedby');
      const holder = f.closest('label') || f; const n = holder.nextElementSibling;
      if (n?.classList.contains('fjYellow')) n.remove();
    });
  }

  // ---------- Animación 5 · Franja de pasto al cambiar Adultos / Niños ----------
  if (typeof showAudience === 'function') {
    const baseAudience = showAudience;
    showAudience = function (children) {
      const before = $('ninos') && !$('ninos').hidden;
      const out = baseAudience.apply(this, arguments);
      const panel = children ? $('ninos') : $('catalogo');
      if (before !== Boolean(children) && panel && !quiet()) {
        const s = document.createElement('div'); s.className = 'fjSweep'; s.setAttribute('aria-hidden', 'true');
        panel.style.position ||= 'relative'; panel.append(s);
        s.addEventListener('animationend', () => s.remove()); setTimeout(() => s.remove(), 1200);
      }
      return out;
    };
  }

  // ---------- Diálogo 6 · Avisos cortos (silbato) ----------
  function toast(text, tone) {
    const t = document.createElement('div');
    t.className = 'fjToast' + (tone ? ' fj' + tone : ''); t.setAttribute('role', 'status');
    t.innerHTML = ICON.whistle + '<span>' + text + '</span><button type="button" aria-label="Cerrar aviso">×</button>';
    t.querySelector('button').onclick = () => t.remove();
    raise().append(t); setTimeout(() => t.remove(), 4000);
  }
  addEventListener('offline', () => toast('<b>Sin conexión.</b> Revisa tu internet y vuelve a intentar.', 'Bad'));
  addEventListener('online', () => toast('<b>Volviste a la cancha.</b> Ya hay conexión.'));
  const savings = $('cartSavings');
  if (savings) {
    let was = '';
    new MutationObserver(() => {
      const now = savings.textContent || '';
      if (/Validando/.test(was) && /aplicado/.test(now)) toast('<b>Cupón aplicado.</b> Tu descuento ya está en el total.');
      was = now;
    }).observe(savings, { childList: true, characterData: true, subtree: true });
  }
})();

// ---------- Confianza: logos de transporte, compra segura y medios de pago ----------
(() => {
  const SHIELD = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.2 8-8 9.5C7.2 20 4 17 4 12V6z"/><path d="M8.5 12l2.5 2.5 4.5-4.5"/></svg>';
  const LOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 11h12v10H6z"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/></svg>';
  const pays = '<div class="fjTrustRow" data-fj-pay hidden><b>Pagas con</b><img src="/pagos/tarjetas.svg" alt="Tarjetas de crédito y débito" loading="lazy"><img src="/pagos/mercado-pago.svg" alt="Mercado Pago" loading="lazy"></div>';
  const block = (where) => '<div class="fjTrust" data-fj-trust="' + where + '">'
    + '<div class="fjTrustRow"><b>Despachamos con</b><img src="/envios/blue-express.svg" alt="Blue Express" loading="lazy"><img src="/envios/starken.png" alt="Starken" loading="lazy"><img src="/envios/correos-chile.svg" alt="Correos de Chile" loading="lazy"></div>'
    + pays
    + '<div class="fjSafe"><div>' + SHIELD + '<span><b>Compra segura.</b> Pagas en el sitio del medio de pago; ¡Juege! no guarda datos de tarjeta.</span></div><div>' + LOCK + '<span><b>Conexión cifrada.</b> Tus datos viajan protegidos por HTTPS.</span></div></div></div>';
  const cartFoot = document.querySelector('#cart .cartFooter');
  cartFoot?.insertAdjacentHTML('beforebegin', block('carro'));
  const foot = document.querySelector('.sitefoot .trust');
  foot?.insertAdjacentHTML('afterend', block('pie'));
  // Solo se muestran los medios de pago que la tienda tiene activos (tienda.js muestra #detailPaymentMethods con Mercado Pago).
  const flag = document.getElementById('detailPaymentMethods'), label = document.getElementById('detailPaymentProvider');
  const sync = () => { const on = Boolean(flag && !flag.hidden && /mercado/i.test(label?.textContent || '')); document.querySelectorAll('[data-fj-pay]').forEach(r => { r.hidden = !on; }); };
  if (flag) new MutationObserver(sync).observe(flag, { attributes: true, attributeFilter: ['hidden'] });
  if (label) new MutationObserver(sync).observe(label, { childList: true, characterData: true, subtree: true });
  sync();
})();
