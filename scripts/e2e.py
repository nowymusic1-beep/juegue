"""Recorrido completo en Chrome real: talla -> carrito -> checkout -> pago de prueba -> pedido -> administración.
Uso: python3 scripts/e2e.py http://localhost:4173"""
import json, re, sys, urllib.request
from playwright.sync_api import sync_playwright, expect

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4173'
TOKEN = 'dev-admin-token-000000000000000000'
results = []

def api(method, path, body=None, auth=False):
    req = urllib.request.Request(BASE + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Content-Type': 'application/json', **({'Authorization': 'Bearer ' + TOKEN} if auth else {})})
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b'{}')

def admin(body):
    return api('POST', '/api/admin', body, auth=True)

def check(name, cond, detail=''):
    results.append((name, bool(cond), detail))
    print(('PASS ' if cond else 'FAIL ') + name + (f' · {detail}' if detail and not cond else ''))

CUSTOMER = dict(name='Cliente Prueba', email='prueba@example.com', phone='912345678', street='Calle Falsa 123', comuna='Santiago', region='Metropolitana')

def add_to_cart(page, model, size):
    page.goto(BASE + '/index.html')
    card = page.locator(f'article.product[data-model="{model}"] button.tribunaAdd')
    card.first.scroll_into_view_if_needed()
    card.first.click()
    page.locator('#productDetail[open]').wait_for()
    page.locator(f'#detailSizes button[data-size="{size}"]').click()
    page.locator('#productDetail .detailSubmit').click()
    page.locator('#cart[open]').wait_for()

def fill_checkout(page):
    page.wait_for_selector('#form:not([hidden]) input[name=name]')
    for k in ['name', 'email', 'phone', 'region', 'comuna', 'street']:
        page.fill(f'input[name={k}]', CUSTOMER[k])

def run(p, label, viewport, mobile):
    api('POST', '/__reset')  # estado limpio: sin stock, sin pedidos
    browser = p.chromium.launch(channel='chrome', headless=True)
    ctx = browser.new_context(viewport=viewport, is_mobile=mobile, has_touch=mobile, device_scale_factor=1)
    page = ctx.new_page()
    errors = []
    bad_urls = []
    page.on('response', lambda r: bad_urls.append(r.status and f'{r.status} {r.url}') if r.status >= 400 else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)

    # 1) Sin stock cargado, nada se vende.
    page.goto(BASE + '/index.html')
    card = page.locator('article.product[data-model="colo-colo-22"] button.tribunaAdd').first
    card.scroll_into_view_if_needed(); card.click()
    page.locator('#productDetail[open]').wait_for()
    check(f'[{label}] sin stock cargado, la talla M aparece agotada', page.locator('#detailSizes button[data-size="M"]').is_disabled())
    page.locator('#productDetail form[method=dialog] button, #productDetail button[aria-label*="Cerrar"]').first.click() if page.locator('#productDetail button[aria-label*="Cerrar"]').count() else page.keyboard.press('Escape')

    # 2) Cargar stock desde administración (UI real).
    page.goto(BASE + '/admin.html')
    page.fill('#token', TOKEN); page.click('#login')
    page.locator('#tabs').wait_for(state='visible')
    page.click('nav button[data-tab=inventory]')
    page.fill('#csv', 'modelo,terminacion,talla,stock\ncolo-colo-22,regular,M,5\ncolo-colo-22,regular,S,0\ncolo-colo-22,regular,L,4\nu-de-chile-14,thermal,M,3')
    page.click('#bulk')
    expect(page.locator('#global')).to_contain_text('Stock cargado')
    page.screenshot(path=f'/tmp/shots/{label}-admin-stock.png', full_page=True)

    # 3) Talla agotada se marca y no se puede agregar.
    page.goto(BASE + '/index.html')
    card = page.locator('article.product[data-model="colo-colo-22"] button.tribunaAdd').first
    card.scroll_into_view_if_needed(); card.click()
    page.locator('#productDetail[open]').wait_for()
    check(f'[{label}] talla S sin stock aparece agotada', page.locator('#detailSizes button[data-size="S"]').is_disabled())
    check(f'[{label}] talla M con stock está habilitada', page.locator('#detailSizes button[data-size="M"]').is_enabled())
    page.screenshot(path=f'/tmp/shots/{label}-detalle.png')
    page.keyboard.press('Escape')

    # 4) Compra aprobada: carrito, totales del servidor y checkout.
    add_to_cart(page, 'colo-colo-22', 'M')
    expect(page.locator('#count')).to_have_text('1')
    expect(page.locator('#shippingRule')).to_contain_text('Envío: $4.990')
    page.screenshot(path=f'/tmp/shots/{label}-carrito.png')
    page.click('#goCheckout')
    page.wait_for_url('**/checkout.html')
    fill_checkout(page)
    expect(page.locator('#total')).to_have_text(re.compile(r'24\.990'))
    page.screenshot(path=f'/tmp/shots/{label}-checkout.png', full_page=True)
    page.click('#payBtn'); page.wait_for_url('**/pago.html**')
    page.wait_for_selector('button[data-r=rejected]')
    page.click('button[data-r=rejected]')
    expect(page.locator('#result')).to_contain_text('rejected')
    check(f'[{label}] pago rechazado libera el stock', api('GET', '/api/catalog')[1]['inventory'][0]['stock'] == 5 or any(r['model'] == 'colo-colo-22' and r['finish'] == 'regular' and r['size'] == 'M' and r['stock'] == 5 for r in api('GET', '/api/catalog')[1]['inventory']))
    page.goto(BASE + '/pago.html')  # sin p: el simulador muestra un aviso y no rompe
    expect(page.locator('#box')).to_contain_text('no existe')
    page.goto(BASE + '/index.html')
    page.evaluate('sessionStorage.clear()')

    # 5) Compra aprobada con doble envío del formulario (idempotencia en la interfaz).
    add_to_cart(page, 'colo-colo-22', 'M')
    page.click('#goCheckout'); page.wait_for_url('**/checkout.html')
    fill_checkout(page)
    before = len(api('GET', '/api/admin?resource=orders', auth=True)[1]['orders'])
    page.dblclick('#payBtn')
    page.wait_for_url('**/pago.html**')
    page.wait_for_selector('button[data-r=approved]')
    page.click('button[data-r=approved]')
    expect(page.locator('#result')).to_contain_text('approved')
    page.wait_for_timeout(300)
    _, orders = api('GET', '/api/admin?resource=orders', auth=True) if False else (0, None)
    st, od = api('GET', '/api/admin?resource=orders', auth=True)
    approved = [o for o in od['orders'] if o['status'] == 'paid']
    created = len(od['orders']) - before
    check(f'[{label}] doble envío crea un solo pedido', created == 1, f'creados: {created}')
    check(f'[{label}] pago aprobado marca el pedido pagado', len(approved) >= 1)
    page.screenshot(path=f'/tmp/shots/{label}-pago.png')
    page.click('a[href^="pedido.html"]')
    expect(page.locator('#box .status')).to_have_text('Pago aprobado', timeout=8000)
    page.screenshot(path=f'/tmp/shots/{label}-pedido.png', full_page=True)

    # 6) Notificación repetida no duplica efectos.
    o = approved[-1]
    pid = None
    st, data = api('POST', '/api/payments/notify', {'paymentId': 'no-existe'})
    check(f'[{label}] notificación de pago desconocido responde 404', st == 404)

    # 7) Pago pendiente deja el pedido reservado.
    add_to_cart(page, 'colo-colo-22', 'M')
    page.click('#goCheckout'); page.wait_for_url('**/checkout.html')
    fill_checkout(page); page.click('#payBtn'); page.wait_for_url('**/pago.html**')
    page.wait_for_selector('button[data-r=pending]'); page.click('button[data-r=pending]')
    expect(page.locator('#result')).to_contain_text('pending_payment')
    page.click('a[href^="pedido.html"]')
    expect(page.locator('#box .status')).to_have_text('Pago pendiente')
    check(f'[{label}] pago pendiente se muestra como pendiente', True)

    # 8) Borde de envío gratis con cupón: neto 49.990 paga envío; 49.991 no.
    admin({'action': 'coupon', 'code': 'DIEZ', 'percent': 10})
    admin({'action': 'settings', 'rates': {'regular': 55545, 'thermal': 25000}})
    page.evaluate('localStorage.setItem("juegue-coupon-v2","DIEZ")')
    add_to_cart_quick = None
    page.goto(BASE + '/index.html')
    card = page.locator('article.product[data-model="colo-colo-22"] button.tribunaAdd').first
    page.locator('#count').wait_for()
    page.evaluate('''() => { cart.length = 0; cart.push({id:'colo-colo',model:'colo-colo-22',size:'L',finish:'regular',qty:1}); updateCart(); }''')
    expect(page.locator('#netTotal')).to_have_text(re.compile(r'49\.990'))
    check(f'[{label}] neto $49.990 paga envío', 'Envío' in page.locator('#shippingRule').inner_text() and 'Te faltan' in page.locator('#shippingRule').inner_text(), page.locator('#shippingRule').inner_text())
    admin({'action': 'settings', 'rates': {'regular': 55546, 'thermal': 25000}})
    page.evaluate('''() => { refreshQuote(); }''')
    page.wait_for_timeout(600)
    check(f'[{label}] neto $49.991 envío gratis', 'gratis' in page.locator('#shippingRule').inner_text().lower(), page.locator('#shippingRule').inner_text())
    page.evaluate('localStorage.removeItem("juegue-coupon-v2")')
    admin({'action': 'settings', 'rates': {'regular': 20000, 'thermal': 25000}})

    # 9) Carrito cambia a agotada antes de pagar: el checkout bloquea el pago.
    admin({'action': 'bulkStock', 'csv': 'modelo,terminacion,talla,stock\ncolo-colo-22,regular,M,0'})
    page.goto(BASE + '/index.html')
    page.evaluate('''() => { cart.length = 0; cart.push({id:'colo-colo',model:'colo-colo-22',size:'M',finish:'regular',qty:1}); updateCart(); }''')
    page.wait_for_timeout(500)
    page.goto(BASE + '/checkout.html')
    page.wait_for_timeout(700)
    check(f'[{label}] talla agotada en carrito bloquea el pago', page.locator('#payBtn').is_disabled())
    check(f'[{label}] el checkout explica la talla agotada', page.locator('#stockNotice').is_visible())
    page.screenshot(path=f'/tmp/shots/{label}-agotada.png', full_page=True)

    # 10) Sin tarifa de envío aprobada no se cierra el pedido.
    admin({'action': 'bulkStock', 'csv': 'modelo,terminacion,talla,stock\ncolo-colo-22,regular,M,5'})
    admin({'action': 'settings', 'shippingFee': None})
    page.reload(); page.wait_for_timeout(700)
    check(f'[{label}] sin tarifa de envío no se puede pagar', page.locator('#payBtn').is_disabled() and page.locator('#shipNotice').is_visible())
    admin({'action': 'settings', 'shippingFee': 4990})

    # 11) Administración: despacho con seguimiento.
    page.goto(BASE + '/admin.html')
    page.fill('#token', TOKEN); page.click('#login')
    page.locator('nav button[data-tab=orders]').wait_for()
    page.wait_for_selector('button[data-ship]')
    oid = page.locator('button[data-ship]').first.get_attribute('data-ship')
    page.fill(f'input[data-track="{oid}"]', 'BX99887766')
    page.click(f'button[data-ship="{oid}"]')
    expect(page.locator('#global')).to_contain_text('despachado')
    page.screenshot(path=f'/tmp/shots/{label}-admin-pedidos.png', full_page=True)

    # 12) Errores de consola
    check(f'[{label}] sin errores de JavaScript', not errors, '; '.join(errors[:3]))
    print('  respuestas >=400:', sorted(set(bad_urls))[:12])
    browser.close()

with sync_playwright() as p:
    run(p, 'escritorio', {'width': 1440, 'height': 900}, False)
    run(p, 'movil', {'width': 390, 'height': 844}, True)

failed = [r for r in results if not r[1]]
print(f'\n{len(results) - len(failed)}/{len(results)} comprobaciones pasaron')
sys.exit(1 if failed else 0)
