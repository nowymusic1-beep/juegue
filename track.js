/* ¡Juege! · Medición propia y anónima: visitas, origen del tráfico, clics, pantallas y embudo de compra.
   Igual que en Nutrición Pura: no guarda nombre, correo, teléfono ni dirección, ni lo que se escribe en los
   formularios. Se envía a /api/track y queda en la base de la tienda (tabla eventos). Se ve en el panel → Clics. */
(function () {
  'use strict';
  var ENDPOINT = '/api/track';
  var queue = [], timer = null, sent = new Set();

  function uid() {
    try { if (crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
    return 'jg-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }
  function store(area, key, make) {
    try { var v = window[area].getItem(key); if (!v) { v = make(); window[area].setItem(key, v); } return v; }
    catch (e) { return make(); }
  }
  var visitor = store('localStorage', 'jg-vid', uid);
  var session = store('sessionStorage', 'jg-sid', uid);

  function platformFrom(host, params) {
    if (params.get('fbclid') || /facebook|instagram|fb\.com|meta/.test(host)) return /instagram|^ig/.test(host) ? 'instagram' : 'meta';
    if (params.get('ttclid') || /tiktok/.test(host)) return 'tiktok';
    if (params.get('gclid') || /google\./.test(host) || host === 'google') return 'google';
    if (/whatsapp|wa\.me/.test(host)) return 'whatsapp';
    if (/youtube|youtu\.be/.test(host)) return 'youtube';
    if (/^(newsletter|email|mail)/.test(host)) return 'email';
    if (!host) return 'directo';
    return 'otro';
  }
  function detectSource() {
    var params = new URLSearchParams(location.search), ref = '';
    try { ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : ''; } catch (e) {}
    if (ref === location.hostname.replace(/^www\./, '')) ref = '';
    var utm = (params.get('utm_source') || '').toLowerCase();
    var signal = utm || params.get('fbclid') || params.get('ttclid') || params.get('gclid') || ref;
    if (!signal) return null;
    var cut = function (k, n) { return (params.get(k) || '').slice(0, n) || null; };
    return {
      origen: (utm || ref || 'directo').slice(0, 80),
      medio: cut('utm_medium', 80) || (ref ? 'referral' : 'cpc'),
      plataforma: platformFrom(utm || ref, params),
      campana: cut('utm_campaign', 120), contenido: cut('utm_content', 120), termino: cut('utm_term', 120),
      referrer: ref || null
    };
  }
  // La atribución queda fija por sesión: manda la primera visita con señal; sin señal es «directo».
  var src = null;
  try { src = JSON.parse(sessionStorage.getItem('jg-src') || 'null'); } catch (e) {}
  var fresh = detectSource();
  if (!src || (fresh && src.plataforma === 'directo')) {
    src = fresh || src || { origen: 'directo', medio: null, plataforma: 'directo', campana: null, contenido: null, termino: null, referrer: null };
    try { sessionStorage.setItem('jg-src', JSON.stringify(src)); } catch (e) {}
  }

  var vw = window.innerWidth || 0;
  var device = vw < 768 ? 'movil' : vw < 1100 ? 'tablet' : 'escritorio';

  function flush(beacon) {
    clearTimeout(timer); timer = null;
    while (queue.length) {
      var payload = JSON.stringify({ events: queue.splice(0, 20) });
      try {
        if (beacon && navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, new Blob([payload], { type: 'application/json' }))) continue;
        fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true }).catch(function () {});
      } catch (e) {}
    }
  }
  // tipo: pagina, click, click_whatsapp, click_salida, scroll, pantalla, ver_producto, elegir_equipo, buscar,
  // agregar_carrito, paso_checkout, iniciar_pago, pedido_whatsapp, compra.
  function track(tipo, data) {
    data = data || {};
    if (data.once) {
      var key = tipo + '|' + (data.producto || '') + '|' + (data.elemento || '') + '|' + location.pathname;
      if (sent.has(key)) return;
      sent.add(key);
    }
    queue.push({
      tipo: tipo, session_id: session, visitor_id: visitor, pagina: location.pathname + location.hash.slice(0, 40),
      producto: data.producto || null, elemento: data.elemento || null,
      valor: data.valor == null ? null : data.valor, detalle: data.detalle || null,
      origen: src.origen, medio: src.medio, plataforma: src.plataforma, campana: src.campana,
      contenido: src.contenido, termino: src.termino, referrer: src.referrer, dispositivo: device
    });
    if (data.now || queue.length >= 10) flush(Boolean(data.now));
    else if (!timer) timer = setTimeout(function () { flush(false); }, 2500);
  }
  window.juegeTrack = track;

  track('pagina');

  // Pantallas: cada vez que se abre un diálogo (carrito, ficha de producto, menú, ayuda, pedido…).
  // El panel de administración no se mide.
  var NAMES = { cart: 'carrito', productDetail: 'ficha de producto', helper: 'ayuda', orderView: 'estado del pedido', 'neon-nav': 'menú', welcome: 'bienvenida' };
  if (window.HTMLDialogElement) {
    ['showModal', 'show'].forEach(function (m) {
      var orig = HTMLDialogElement.prototype[m];
      if (!orig) return;
      HTMLDialogElement.prototype[m] = function () {
        var wasOpen = this.open, r = orig.apply(this, arguments);
        if (!wasOpen && this.id !== 'admin') track('pantalla', { elemento: NAMES[this.id] || this.id || 'diálogo' });
        return r;
      };
    });
  }

  // Clics: botones, enlaces y elementos con data-track. Separa las salidas a WhatsApp y a otros sitios.
  document.addEventListener('click', function (ev) {
    var t = ev.target && ev.target.closest ? ev.target.closest('a,button,summary,[data-track],[data-open-product],[data-size]') : null;
    if (!t || t.closest('#admin') || t.id === 'openAdmin') return;
    var href = t.tagName === 'A' ? t.href || '' : '', tipo = 'click', host = '', path = '';
    try { if (href) { var u = new URL(href, location.href); host = u.hostname; path = u.pathname; } } catch (e) {}
    if (/wa\.me|whatsapp/.test(host)) tipo = 'click_whatsapp';
    else if (host && host !== location.hostname && /^https?:/.test(href)) tipo = 'click_salida';
    var label = t.getAttribute('data-track') || (t.getAttribute('data-size') ? 'Talla ' + t.getAttribute('data-size') : '') || t.getAttribute('aria-label') || (t.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60) || t.id || t.getAttribute('title') || t.tagName.toLowerCase();
    var card = t.closest('[data-model]');
    var doc = document.documentElement, h = Math.max(doc.scrollHeight, 1), w = Math.max(doc.clientWidth, 1);
    var dlg = t.closest('dialog');
    track(tipo, {
      elemento: label,
      producto: (card && card.getAttribute('data-model')) || t.getAttribute('data-ribbon') || null,
      valor: t.getAttribute('data-track-valor') ? Number(t.getAttribute('data-track-valor')) : null,
      detalle: {
        zona: dlg ? NAMES[dlg.id] || dlg.id : (t.closest('section[id],header,footer,nav') || {}).id || null,
        x: Math.round(Math.min(100, Math.max(0, ev.pageX / w * 100)) * 10) / 10,
        y: Math.round(Math.min(100, Math.max(0, ev.pageY / h * 100)) * 10) / 10,
        destino: tipo === 'click' ? undefined : (host + path).slice(0, 120)
      },
      now: tipo !== 'click'
    });
  }, true);

  // Profundidad de scroll: 25, 50, 75 y 100 %, una vez por página.
  var marks = [25, 50, 75, 100], ticking = false;
  window.addEventListener('scroll', function () {
    if (ticking) return; ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      var d = document.documentElement, total = d.scrollHeight - window.innerHeight;
      var pct = total > 0 ? (window.scrollY / total) * 100 : 100;
      marks.forEach(function (m) { if (pct >= m - 1) track('scroll', { elemento: m + '%', valor: m, once: true }); });
    });
  }, { passive: true });

  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') flush(true); });
  window.addEventListener('pagehide', function () { flush(true); });
})();
